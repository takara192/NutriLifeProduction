const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/foods', require('./routes/foodRoutes'));
app.use('/api/meal-analyses', require('./routes/mealAnalysisRoutes'));
app.use('/api/diary', require('./routes/mealDiaryRoutes'));

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number(error.status) || (error.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    const message = status === 500 ? 'Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.' : error.message;
    return res.status(status).json({ status: 'error', code: error.code || 'REQUEST_ERROR', message });
});

// API kiểm tra server
app.get('/', (req, res) => {
    res.json({
        status: 'success',
        message: 'Nutrition Diary API is running'
    });
});

app.get('/api/health', (req, res) => {
    res.json({
        status: 'success',
        message: 'Server is healthy, cảm ơn Hiếu Đẹp Trai đã kiểm tra',
    });
});

const PORT = process.env.NUTRITION_PORT || 5000;

if (require.main === module) {
    const host = process.env.NUTRITION_HOST || '127.0.0.1';
    app.listen(PORT, host, () => {
        console.log(`Nutrition API listening on ${host}:${PORT}`);
    });
}

module.exports = app;
