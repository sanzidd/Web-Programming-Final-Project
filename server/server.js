const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Connect to MongoDB
connectDB().then(() => {
  // Silent auto-migration to link existing teacher users to profiles
  const TeacherUser = require('./models/TeacherUser');
  const Teacher = require('./models/Teacher');
  
  TeacherUser.find({ teacher: { $exists: false } })
    .then(async (users) => {
      for (const user of users) {
        try {
          const teacher = await Teacher.findOne({ email: user.email.toLowerCase() }) 
            || await Teacher.findOne({ name: user.name });
          if (teacher) {
            user.teacher = teacher._id;
            if (!teacher.email) {
              teacher.email = user.email;
              await teacher.save();
            }
            await user.save();
            console.log(`[Auto-Migration] Linked teacher user ${user.email} to profile ${teacher.name}`);
          }
        } catch (err) {
          console.error('[Auto-Migration] Error linking teacher user:', err);
        }
      }
    })
    .catch(err => console.error('[Auto-Migration] Error running teacher user migration:', err));

  // Safe drop of legacy hash index on feedbacklogs if it exists
  const mongoose = require('mongoose');
  mongoose.connection.collection('feedbacklogs').dropIndex('hash_1').catch(() => {});

  // Auto-seed OBE Course Catalog & default Feedback Questions Config
  const CourseCatalog = require('./models/CourseCatalog');
  const FeedbackConfig = require('./models/FeedbackConfig');
  CourseCatalog.ensureSeeded()
    .then(() => console.log('[Catalog] Pre-enlisted OBE courses & COs synchronized'))
    .catch(err => console.error('[Catalog] Seed error:', err.message));
  FeedbackConfig.getConfig()
    .then(() => console.log('[FeedbackConfig] Default feedback questions ready'))
    .catch(err => console.error('[FeedbackConfig] Init error:', err.message));

  // Feedback Intelligence: analyse submissions that were saved while the NLP service was unavailable.
  const nlpClient = require('./services/nlpClient');
  if (nlpClient.isConfigured()) {
    setTimeout(() => {
      require('./services/feedbackIntelligence').analyzePending({ limit: 500 })
        .then(n => { if (n) console.log(`[NLP] ${n} feedback submission(s) queued for analysis`); })
        .catch(err => console.error('[NLP] Pending analysis error:', err.message));
    }, 15000);
  } else {
    console.log('[NLP] NLP_SERVICE_URL not set: Feedback Intelligence is off');
  }
});

// Routes
app.use('/api/departments', require('./routes/departmentRoutes'));
app.use('/api/teachers', require('./routes/teacherRoutes'));
app.use('/api/feedback', require('./routes/feedbackRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/analytics', require('./routes/analyticsRoutes'));
app.use('/api/students', require('./routes/studentRoutes'));
app.use('/api/teacher-auth', require('./routes/teacherAuthRoutes'));
app.use('/api/password-reset', require('./routes/passwordResetRoutes'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'RUET Feedback API is running' });
});


// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ 
    message: 'Something went wrong!', 
    error: process.env.NODE_ENV === 'development' ? err.message : undefined 
  });
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => {
  console.log(`🚀 RUET Feedback Server running on port ${PORT}`);
  
  // Keep-alive ping to prevent Render from sleeping (free tier)
  const https = require('https');
  const url = "https://web-programming-final-project-ac5f.onrender.com/api/health";
  
  setInterval(() => {
    https.get(url, (res) => {
      if (res.statusCode === 200) {
        console.log('✅ Keep-alive ping successful');
      } else {
        console.log(`⚠️ Keep-alive ping failed with status code: ${res.statusCode}`);
      }
    }).on('error', (err) => {
      console.error('❌ Keep-alive ping error:', err.message);
    });
  }, 5 * 60 * 1000); // 5 minutes in milliseconds
});
