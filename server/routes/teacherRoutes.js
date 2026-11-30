const express = require('express');
const router = express.Router();
const { 
  getTeachers, getTeacher, getTopTeachers, getBottomTeachers, getPublicStats,
  createTeacher, updateTeacher, deleteTeacher, resetTeacherPassword 
} = require('../controllers/teacherController');
const { auth } = require('../middleware/auth');

// Public: only aggregate numbers for the home page (no individual ratings).
router.get('/stats', getPublicStats);

// Admin-only: individual teacher ratings are evaluation data and must not be public.
router.get('/', auth, getTeachers);
router.get('/top', auth, getTopTeachers);
router.get('/bottom', auth, getBottomTeachers);
router.get('/:id', auth, getTeacher);

// Admin-only CRUD routes
router.post('/', auth, createTeacher);
router.put('/:id', auth, updateTeacher);
router.delete('/:id', auth, deleteTeacher);
router.post('/:id/reset-password', auth, resetTeacherPassword);

module.exports = router;
