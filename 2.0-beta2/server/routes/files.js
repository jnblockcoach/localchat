// 文件上传/下载/预览 API
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const Files = require('../models/files');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { rateLimit } = require('../rate-limit');
const { badRequest, forbidden, notFound, tooLarge } = require('../errors');
const { stripControlSingleLine } = require('../sanitize');
const { parseId } = require('../util/parse');
const { checkUploadQuota } = require('../quota');
const config = require('../config');
const logger = require('../logger');

const router = express.Router();
fs.mkdirSync(config.FILES_DIR, { recursive: true });

function cleanOriginalName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'));
  const cleaned = stripControlSingleLine(base).slice(0, 255);
  return cleaned || 'file';
}

const storage = multer.diskStorage({
  destination: config.FILES_DIR,
  filename(req, file, cb) {
    const ext = path.extname(cleanOriginalName(file.originalname)).toLowerCase();
    cb(null, crypto.randomBytes(16).toString('hex') + ext);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.LIMITS.uploadBytes },
  fileFilter(req, file, cb) {
    const ext = path.extname(cleanOriginalName(file.originalname)).toLowerCase();
    if (!config.UPLOAD_EXTS.includes(ext)) return cb(badRequest(`不支持的文件格式: ${ext}`));
    cb(null, true);
  },
});

function removeUploaded(req) {
  try {
    if (req.file && req.file.path) fs.unlinkSync(req.file.path);
  } catch {}
}

const FILE_PARAMS = { id: { type: 'id' } };
const USER_QUERY = { userId: { type: 'id' } };

router.post(
  '/upload',
  rateLimit(config.RATE.upload),
  validate({ query: { uploaderId: { type: 'id' } } }),
  requireIdentity({ field: 'uploaderId', source: 'query' }),
  upload.single('file'),
  (req, res) => {
    try {
      if (!req.file) throw badRequest('缺少文件');
      if (!req.authUserId) {
        removeUploaded(req);
        throw badRequest('缺少上传者ID');
      }

      // 表单 uploaderId 仅作一致性交叉校验，实际以已验证身份为准
      if (req.body && req.body.uploaderId !== undefined) {
        if (parseId(req.body.uploaderId) !== req.authUserId) {
          removeUploaded(req);
          throw forbidden('上传者身份不一致');
        }
      }

      const quota = checkUploadQuota(req.authUserId, req.file.size);
      if (!quota.ok) {
        removeUploaded(req);
        throw tooLarge(quota.error);
      }

      const file = Files.create(
        cleanOriginalName(req.file.originalname),
        req.file.filename,
        req.file.mimetype,
        req.file.size,
        req.authUserId
      );
      logger.info(`文件上传: id=${file.id} size=${file.size} uploader=${req.authUserId}`);
      res.json({ file: Files.publicView(file) });
    } catch (err) {
      removeUploaded(req);
      throw err;
    }
  }
);

router.get(
  '/:id/download',
  validate({ params: FILE_PARAMS, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const fileId = req.data.params.id;
    if (!Files.canAccess(fileId, req.authUserId)) throw forbidden('无权访问该文件');
    const file = Files.byId(fileId);
    if (!file) throw notFound('文件不存在');
    const filePath = path.join(config.FILES_DIR, file.stored_name);
    if (!fs.existsSync(filePath)) throw notFound('文件不存在');
    res.download(filePath, file.original_name);
  }
);

router.get(
  '/:id/info',
  validate({ params: FILE_PARAMS, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const fileId = req.data.params.id;
    if (!Files.canAccess(fileId, req.authUserId)) throw forbidden('无权访问该文件');
    const file = Files.byId(fileId);
    if (!file) throw notFound('文件不存在');
    res.json(Files.publicView(file));
  }
);

router.get(
  '/:id/preview',
  validate({ params: FILE_PARAMS, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const fileId = req.data.params.id;
    if (!Files.canAccess(fileId, req.authUserId)) throw forbidden('无权访问该文件');
    const file = Files.byId(fileId);
    if (!file) throw notFound('文件不存在');

    const ext = path.extname(file.original_name).toLowerCase();
    const previewable = [
      ...config.PREVIEW_IMAGE_EXTS,
      ...config.PREVIEW_TEXT_EXTS,
      ...config.PREVIEW_MEDIA_EXTS,
    ];
    if (!previewable.includes(ext)) throw badRequest('不支持预览');

    const filePath = path.join(config.FILES_DIR, file.stored_name);
    if (!fs.existsSync(filePath)) throw notFound('文件不存在');
    res.sendFile(filePath);
  }
);

module.exports = router;
