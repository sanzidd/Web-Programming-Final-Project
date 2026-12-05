/* eslint-disable react-hooks/exhaustive-deps */
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { 
  MessageSquare, Star, Users, Building2, TrendingUp, TrendingDown,
  ArrowUpRight, Clock, ChevronRight, Download, BookOpen, UserCheck, Key, Trash2, FileQuestion, FlaskConical
} from 'lucide-react';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import AdminAssignments from '../components/AdminAssignments';
import AdminTeachers from '../components/AdminTeachers';
import AdminQuestions from '../components/AdminQuestions';
import AdminInsights from '../components/AdminInsights';
import { AdminEarlyWarnings } from '../components/EarlyWarnings';
import DemoDataModal from '../components/DemoDataModal';
import './Dashboard.css';

const COLORS = ['#EF4444', '#F59E0B', '#818CF8', '#10B981', '#D4A843'];

function KPICard({ icon, label, value, trend, color, delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="kpi-card"
      style={{ '--kpi-color': color }}
    >
      <div className="kpi-header">
        <div className="kpi-icon" style={{ background: `${color}20`, color }}>
          {icon}
        </div>
        {trend && (
          <div className={`kpi-trend ${trend > 0 ? 'trend-up' : 'trend-down'}`}>
            {trend > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
            <span>{Math.abs(trend)}%</span>
          </div>
        )}
      </div>
      <div className="kpi-value font-display">{value}</div>
      <div className="kpi-label">{label}</div>
    </motion.div>
  );
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="chart-tooltip-value" style={{ color: p.color }}>
          {p.name}: {p.value}
        </p>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [deptAnalytics, setDeptAnalytics] = useState([]);
  const [topTeachers, setTopTeachers] = useState([]);
  const [bottomTeachers, setBottomTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  // Bumped after demo data changes so the insight and early-warning panels load again.
  const [dataVersion, setDataVersion] = useState(0);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      return toast.error('New passwords do not match');
    }
    if (passwordForm.newPassword.length < 6) {
      return toast.error('New password must be at least 6 characters');
    }
    try {
      await api.post('/admin/change-password', {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      toast.success('Password changed successfully!');
      setShowPasswordModal(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to change password');
    }
  };

  const fetchData = async () => {
    try {
      const [overviewRes, deptRes, topRes, bottomRes] = await Promise.all([
        api.get('/analytics/overview'),
        api.get('/analytics/departments'),
        api.get('/teachers/top?limit=5'),
        api.get('/teachers/bottom?limit=5')
      ]);
      setOverview(overviewRes.data);
      setDeptAnalytics(deptRes.data);
      setTopTeachers(topRes.data);
      setBottomTeachers(bottomRes.data);
    } catch {
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };


  useEffect(() => {
    fetchData();
  }, []);

  const exportCSV = () => {
    if (!overview?.recentFeedbacks) return;
    const headers = ['Date', 'Teacher', 'Department', 'Course', 'Rating', 'Comment'];
    const rows = overview.recentFeedbacks.map(f => [
      new Date(f.createdAt).toLocaleDateString(),
      `"${(f.teacher?.name || '').replace(/"/g, '""')}"`,
      `"${(f.department?.name || '').replace(/"/g, '""')}"`,
      `"${(f.courseName || '').replace(/"/g, '""')}"`,
      f.rating ?? '',
      `"${(f.comment || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ruet-feedback-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV exported successfully!');
  };

  const handleResetTestData = async () => {
    const confirmed = window.confirm(
      "⚠️ RESET ALL TEST DATA?\n\n" +
      "This will permanently:\n" +
      "• Delete all student accounts\n" +
      "• Delete all feedback records and submission logs\n" +
      "• Reset all faculty ratings and feedback counters to 0\n\n" +
      "Teachers, departments, and course assignments will remain preserved for real students to register and evaluate.\n\n" +
      "Proceed with reset?"
    );
    if (!confirmed) return;

    const typed = window.prompt('This cannot be undone. Type RESET (in capital letters) to permanently delete all students and feedback.');
    if (typed === null) return;
    if (typed.trim() !== 'RESET') {
      toast.error('Reset cancelled: confirmation text did not match "RESET".');
      return;
    }

    try {
      const res = await api.post('/admin/reset-test-data', { confirm: 'RESET' });
      toast.success(res.data.message || 'All test students and feedbacks cleared!');
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reset test data');
    }
  };

  if (loading) {
    return (
      <div className="dashboard-page page-transition">
        <div className="container">
          <div className="kpi-grid">
            {[1,2,3,4].map(i => (
              <div key={i} className="kpi-card">
                <div className="skeleton skeleton-circle" />
                <div className="skeleton skeleton-heading" style={{ marginTop: 16 }} />
                <div className="skeleton skeleton-text" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const deptChartData = deptAnalytics
    .filter(d => d.feedbackCount > 0)
    .sort((a, b) => b.avgRating - a.avgRating)
    .slice(0, 10)
    .map(d => ({
      id: d.department._id,
      name: d.department.code,
      rating: d.avgRating,
      feedbacks: d.feedbackCount,
    }));

  return (
    <div className="dashboard-page page-transition">
      <div className="container">
        {/* Header */}
        <div className="dashboard-header">
          <div>
            <h1 className="font-display dashboard-title">Dashboard</h1>
            <p className="dashboard-subtitle">Overview of teacher feedback analytics</p>
          </div>
          <div className="dashboard-actions" style={{ flexWrap: 'wrap', gap: '10px' }}>
            <button
              onClick={() => setShowDemoModal(true)}
              className="btn btn-secondary btn-sm"
              title="Add realistic demo feedback to up to 5 courses, or remove it again"
            >
              <FlaskConical size={14} />
              Demo Data
            </button>
            <button 
              onClick={handleResetTestData} 
              className="btn btn-secondary btn-sm"
              style={{ borderColor: 'rgba(239, 68, 68, 0.4)', color: '#EF4444', display: 'flex', alignItems: 'center', gap: '6px' }}
              title="Delete all test students, test feedbacks, and reset ratings to 0"
            >
              <Trash2 size={14} />
              Reset Test Data
            </button>
            <button onClick={() => setShowPasswordModal(true)} className="btn btn-secondary btn-sm">
              <Key size={14} />
              Change Password
            </button>
            <button onClick={exportCSV} className="btn btn-secondary btn-sm">
              <Download size={14} />
              Export CSV
            </button>
            <Link to="/analytics" className="btn btn-primary btn-sm">
              <ArrowUpRight size={14} />
              Full Analytics
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: '10px', marginBottom: '25px', borderBottom: '1px solid var(--border-default)', paddingBottom: '12px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setActiveTab('overview')}
            className={`btn ${activeTab === 'overview' ? 'btn-primary' : 'btn-outline'}`}
            style={{ padding: '8px 18px' }}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('assignments')}
            className={`btn ${activeTab === 'assignments' ? 'btn-primary' : 'btn-outline'}`}
            style={{ padding: '8px 18px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <BookOpen size={16} /> Create Assignment
          </button>
          <button
            onClick={() => setActiveTab('teachers')}
            className={`btn ${activeTab === 'teachers' ? 'btn-primary' : 'btn-outline'}`}
            style={{ padding: '8px 18px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <UserCheck size={16} /> Manage Teachers
          </button>
          <button
            onClick={() => setActiveTab('questions')}
            className={`btn ${activeTab === 'questions' ? 'btn-primary' : 'btn-outline'}`}
            style={{ padding: '8px 18px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <FileQuestion size={16} /> Feedback Questions
          </button>
        </div>

        {activeTab === 'overview' && (
          <>
            {/* KPI Cards */}
            <div className="kpi-grid">
              <KPICard
                icon={<MessageSquare size={22} />}
                label="Total Feedbacks"
                value={overview?.totalFeedbacks || 0}
                color="#D4A843"
                delay={0}
              />
              <KPICard
                icon={<Star size={22} />}
                label="Average Rating"
                value={`${overview?.avgRating || 0} / 5`}
                color="#10B981"
                delay={0.1}
              />
              <KPICard
                icon={<Users size={22} />}
                label="Total Teachers"
                value={overview?.totalTeachers || 0}
                color="#818CF8"
                delay={0.2}
              />
              <KPICard
                icon={<Building2 size={22} />}
                label="Departments"
                value={overview?.totalDepartments || 0}
                color="#F43F5E"
                delay={0.3}
              />
            </div>

            {/* Feedback Intelligence (NLP analysis of written comments) */}
            <AdminInsights key={`insights-${dataVersion}`} departments={deptAnalytics} />

            {/* Early warnings and "You said, we did" updates */}
            <AdminEarlyWarnings key={`warnings-${dataVersion}`} departments={deptAnalytics} />

            {/* Charts Row */}
            <div className="charts-row">
              {/* Rating Distribution Pie */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="chart-card glass-card"
              >
                <h3 className="chart-title">Rating Distribution</h3>
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie
                      data={overview?.ratingDistribution || []}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={3}
                      animationBegin={0}
                      animationDuration={800}
                    >
                      {overview?.ratingDistribution?.map((_, i) => (
                        <Cell key={i} fill={COLORS[i]} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="chart-legend">
                  {overview?.ratingDistribution?.map((item, i) => (
                    <div key={i} className="legend-item">
                      <div className="legend-dot" style={{ background: COLORS[i] }} />
                      <span>{item.label}: {item.count}</span>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Department Comparison Bar */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="chart-card glass-card"
              >
                <h3 className="chart-title">Department Ratings</h3>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={deptChartData} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" />
                    <XAxis type="number" domain={[0, 5]} tick={{ fill: '#94A3B8', fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" tick={{ fill: '#94A3B8', fontSize: 12 }} width={50} />
                    <Tooltip content={<CustomTooltip />} cursor={{fill: 'rgba(255,255,255,0.05)'}} />
                    <Bar 
                      dataKey="rating" 
                      name="Avg Rating" 
                      fill="#D4A843" 
                      radius={[0, 6, 6, 0]} 
                      barSize={18} 
                      onClick={(data) => {
                        if (data && data.payload && data.payload.id) {
                          navigate(`/department/${data.payload.id}`);
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    />
                  </BarChart>
                </ResponsiveContainer>
                <p className="text-secondary" style={{ fontSize: '0.8rem', marginTop: '8px', textAlign: 'center' }}>Click a bar to view department details</p>
              </motion.div>
            </div>

            {/* Top/Bottom Teachers */}
            <div className="bottom-row">

              {/* Top Teachers */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45 }}
                className="chart-card glass-card"
              >
                <h3 className="chart-title">
                  <TrendingUp size={18} style={{ color: 'var(--ruet-emerald)' }} />
                  Top Rated Teachers
                </h3>
                <div className="teacher-list">
                  {topTeachers.map((t, i) => (
                    <Link to={`/teacher/${t._id}`} key={t._id} className="teacher-list-item">
                      <div className="teacher-rank rank-top">{i + 1}</div>
                      <div className="teacher-list-info">
                        <span className="teacher-list-name">{t.name}</span>
                        <span className="teacher-list-dept">{t.department?.code}</span>
                      </div>
                      <div className="teacher-list-rating">
                        <Star size={14} style={{ color: 'var(--ruet-gold)' }} />
                        <span>{t.avgRating.toFixed(1)}</span>
                      </div>
                      <ChevronRight size={14} className="teacher-list-arrow" />
                    </Link>
                  ))}
                </div>
              </motion.div>

              {/* Bottom Teachers */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="chart-card glass-card"
              >
                <h3 className="chart-title">
                  <TrendingDown size={18} style={{ color: 'var(--text-danger)' }} />
                  Needs Improvement
                </h3>
                <div className="teacher-list">
                  {bottomTeachers.map((t, i) => (
                    <Link to={`/teacher/${t._id}`} key={t._id} className="teacher-list-item">
                      <div className="teacher-rank rank-bottom">{i + 1}</div>
                      <div className="teacher-list-info">
                        <span className="teacher-list-name">{t.name}</span>
                        <span className="teacher-list-dept">{t.department?.code}</span>
                      </div>
                      <div className="teacher-list-rating">
                        <Star size={14} style={{ color: 'var(--text-danger)' }} />
                        <span>{t.avgRating.toFixed(1)}</span>
                      </div>
                      <ChevronRight size={14} className="teacher-list-arrow" />
                    </Link>
                  ))}
                </div>
              </motion.div>
            </div>

            {/* Recent Feedbacks */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.55 }}
              className="chart-card glass-card recent-feedbacks"
            >
              <h3 className="chart-title">
                <Clock size={18} style={{ color: 'var(--ruet-gold)' }} />
                Recent Feedbacks
              </h3>
              <div className="feedback-table-wrap">
                <table className="feedback-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Teacher</th>
                      <th>Dept</th>
                      <th>Rating</th>
                      <th>Comment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview?.recentFeedbacks?.map((f) => (
                      <tr key={f._id}>
                        <td className="td-date">{new Date(f.createdAt).toLocaleDateString()}</td>
                        <td className="td-teacher">{f.teacher?.name || '—'}</td>
                        <td>
                          <span className="badge badge-blue">{f.department?.code || '—'}</span>
                        </td>
                        <td>
                          <div className="td-rating">
                            <Star size={12} style={{ color: 'var(--ruet-gold)' }} />
                            {f.rating}
                          </div>
                        </td>
                        <td className="td-comment">{f.comment || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          </>
        )}

        {activeTab === 'assignments' && <AdminAssignments />}
        {activeTab === 'teachers' && <AdminTeachers />}
        {activeTab === 'questions' && <AdminQuestions />}
      </div>

      {showDemoModal && (
        <DemoDataModal
          onClose={() => setShowDemoModal(false)}
          onChanged={() => { fetchData(); setDataVersion(v => v + 1); }}
        />
      )}

      {showPasswordModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: '20px'
        }}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="glass-card"
            style={{ width: '100%', maxWidth: '400px', padding: '30px', background: 'var(--bg-card)' }}
          >
            <h3 className="font-display" style={{ marginBottom: '20px', fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Key size={20} style={{ color: 'var(--ruet-gold)' }} />
              Change Password
            </h3>
            <form onSubmit={handlePasswordChange} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div>
                <label className="form-label">Current Password *</label>
                <input 
                  type="password" className="form-input" 
                  value={passwordForm.currentPassword} onChange={e => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="form-label">New Password *</label>
                <input 
                  type="password" className="form-input" 
                  value={passwordForm.newPassword} onChange={e => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="form-label">Confirm New Password *</label>
                <input 
                  type="password" className="form-input" 
                  value={passwordForm.confirmPassword} onChange={e => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px' }}>
                <button type="button" onClick={() => setShowPasswordModal(false)} className="btn btn-outline">Cancel</button>
                <button type="submit" className="btn btn-primary">Change Password</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

