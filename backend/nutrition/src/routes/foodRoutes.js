const express = require('express');
const demoIdentity = require('../middlewares/demoIdentity');
const controller = require('../controllers/foodController');

const router = express.Router();
router.use(demoIdentity);
router.get('/', controller.listFoods);
router.get('/:id/servings', controller.listServings);
router.post('/manual', controller.createManualFood);

module.exports = router;
