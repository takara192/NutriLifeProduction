const express = require('express');
const multer = require('multer');
const demoIdentity = require('../middlewares/demoIdentity');
const controller = require('../controllers/mealAnalysisController');

const router = express.Router();
const acceptedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!acceptedImageTypes.has(file.mimetype)) {
      const error = new Error('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
      error.status = 415;
      return callback(error);
    }
    return callback(null, true);
  },
});

router.use(demoIdentity);
router.post('/', upload.single('image'), controller.analyzeMeal);
router.get('/:id', controller.getAnalysis);
router.get('/draft-foods/search', controller.searchFoods);
router.patch('/drafts/:id', controller.updateDraft);
router.post('/drafts/:id/confirm', controller.confirmDraft);

module.exports = router;
