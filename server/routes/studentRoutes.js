const express = require('express');
const jwt = require('jsonwebtoken');
const Student = require('../models/Student');
const studentAuth = require('../middleware/studentAuth');
const { seriesFromRoll, departmentFromRoll } = require('../utils/rollUtils');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'ruet-feedback-secret-2026';

// POST /api/students/register
router.post('/register', async (req, res) => {
  try {
    const { roll, name, email, password, departmentId } = req.body || {};

    // Validation
    if (!roll || typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string') {
      return res.status(400).json({ message: 'Roll number, name, email, and password are required' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const trimmedRoll = String(roll).trim();
    if (!/^\d{6,8}$/.test(trimmedRoll)) {
      return res.status(400).json({ message: 'Please enter your RUET roll number using digits only (e.g. 2204040)' });
    }

    // Series and department are encoded in the roll (2204040 -> series 22, dept 04 = ETE).
    const rollDept = await departmentFromRoll(trimmedRoll);
    if (rollDept && departmentId && String(departmentId) !== String(rollDept._id)) {
      return res.status(400).json({ message: `Roll ${trimmedRoll} belongs to the ${rollDept.name} department. Please select ${rollDept.code} or check your roll number.` });
    }
    const resolvedDepartment = rollDept ? rollDept._id : (departmentId || undefined);

    // Check if roll already exists
    const existingRoll = await Student.findOne({ roll: trimmedRoll });
    if (existingRoll) {
      return res.status(400).json({ message: 'This roll number is already registered' });
    }

    // Check if email already exists
    const existingEmail = await Student.findOne({ email: email.trim().toLowerCase() });
    if (existingEmail) {
      return res.status(400).json({ message: 'This email is already registered' });
    }

    // Create student (series always follows the roll)
    const student = new Student({
      roll: trimmedRoll,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      department: resolvedDepartment,
      series: seriesFromRoll(trimmedRoll),
    });

    await student.save();
    if (student.department) {
      await student.populate('department', 'name code');
    }

    // Generate JWT
    const token = jwt.sign(
      { id: student._id, role: 'student', roll: student.roll },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'Registration successful',
      token,
      student: {
        id: student._id,
        roll: student.roll,
        name: student.name,
        email: student.email,
        series: student.series,
        department: student.department,
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Registration failed. Please try again.' });
  }
});

// POST /api/students/login
router.post('/login', async (req, res) => {
  try {
    const { roll, password } = req.body || {};

    if (!roll || typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Roll number and password are required' });
    }

    const trimmedRoll = String(roll).trim();

    // Find student by roll
    const student = await Student.findOne({ roll: trimmedRoll }).populate('department', 'name code');
    if (!student) {
      return res.status(401).json({ message: 'Invalid roll number or password' });
    }

    // Check password
    const isMatch = await student.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid roll number or password' });
    }

    // Auto-repair series if missing or mismatched with roll
    if (student.roll && student.roll.length >= 2) {
      const rollSeries = student.roll.substring(0, 2);
      if (!student.series || student.series !== rollSeries) {
        student.series = rollSeries;
        await student.save();
      }
    }

    // Keep the department in line with the roll (fixes missing or mismatched departments)
    const rollDept = await departmentFromRoll(student.roll);
    const currentDeptId = student.department?._id || student.department;
    if (rollDept && String(currentDeptId || '') !== String(rollDept._id)) {
      student.department = rollDept._id;
      await student.save();
      await student.populate('department', 'name code');
    }

    // Generate JWT
    const token = jwt.sign(
      { id: student._id, role: 'student', roll: student.roll },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Login successful',
      token,
      student: {
        id: student._id,
        roll: student.roll,
        name: student.name,
        email: student.email,
        series: student.series,
        department: student.department,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Login failed. Please try again.' });
  }
});

// GET /api/students/me — Get current student profile
router.get('/me', studentAuth, async (req, res) => {
  try {
    const student = await Student.findById(req.studentId)
      .select('-password')
      .populate('department', 'name code');
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }
    res.json(student);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch profile' });
  }
});

// PUT /api/students/profile — Update student profile (e.g. department, series)
router.put('/profile', studentAuth, async (req, res) => {
  try {
    const { name } = req.body || {};
    const student = await Student.findById(req.studentId);
    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }

    // Series and department are derived from the roll and cannot be edited here,
    // otherwise a student could unlock other batches' or departments' courses.
    if (typeof name === 'string' && name.trim()) student.name = name.trim();

    await student.save();
    await student.populate('department', 'name code');

    res.json({
      message: 'Profile updated successfully',
      student: {
        id: student._id,
        roll: student.roll,
        name: student.name,
        email: student.email,
        series: student.series,
        department: student.department,
      }
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ message: 'Failed to update profile' });
  }
});

// POST /api/students/change-password — Student change password
router.post('/change-password', studentAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long' });
    }

    const student = await Student.findById(req.studentId);
    if (!student) {
      return res.status(404).json({ message: 'Student account not found' });
    }

    const isMatch = await student.comparePassword(String(currentPassword));
    if (!isMatch) {
      // 400, not 401: the session is valid, only the typed password is wrong (401 logs the user out).
      return res.status(400).json({ message: 'Incorrect current password' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must be different from current password' });
    }

    student.password = newPassword;
    await student.save();

    res.json({ message: 'Password changed successfully!' });
  } catch (error) {
    console.error('Student change password error:', error);
    res.status(500).json({ message: 'Failed to change password. Please try again.' });
  }
});

module.exports = router;
