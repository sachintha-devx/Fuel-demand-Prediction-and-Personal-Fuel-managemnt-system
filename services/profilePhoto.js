const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const uploadDir = path.resolve(__dirname, '..', 'public', 'uploads', 'profiles');
const MAX_BYTES = 2 * 1024 * 1024;

function ensureUploadDir() {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

function detectImage(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function storedFilePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.startsWith('/uploads/profiles/')) return null;
  const base = path.basename(relativePath);
  if (base !== relativePath.slice('/uploads/profiles/'.length)) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(base)) return null;
  const full = path.resolve(uploadDir, base);
  const root = path.resolve(uploadDir);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

function removeStoredPhoto(relativePath) {
  const full = storedFilePath(relativePath);
  if (!full || !fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}

function saveProfilePhoto(userId, buffer) {
  const extension = detectImage(buffer);
  if (!extension) {
    const error = new Error('Upload a JPEG, PNG, or WebP image.');
    error.statusCode = 400;
    throw error;
  }
  if (buffer.length > MAX_BYTES) {
    const error = new Error('Profile photos must be 2 MB or smaller.');
    error.statusCode = 400;
    throw error;
  }
  ensureUploadDir();
  const filename = `${Number(userId)}-${crypto.randomBytes(8).toString('hex')}.${extension}`;
  fs.writeFileSync(path.join(uploadDir, filename), buffer);
  return `/uploads/profiles/${filename}`;
}

module.exports = {
  upload,
  uploadDir,
  detectImage,
  storedFilePath,
  removeStoredPhoto,
  saveProfilePhoto,
  ensureUploadDir,
};
