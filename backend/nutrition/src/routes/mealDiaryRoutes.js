const express = require('express');
const demoIdentity = require('../middlewares/demoIdentity');
const controller = require('../controllers/mealDiaryController');

const router = express.Router();
router.use(demoIdentity);
router.get('/', controller.getDiary);
router.post('/meals', controller.createMeal);
router.patch('/meals/:id', controller.updateMeal);
router.delete('/meals/:id', controller.deleteMeal);
router.post('/water-entries', controller.addWater);
router.delete('/water-entries/:id', controller.deleteWater);

module.exports = router;
