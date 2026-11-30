import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { 
  MessageSquarePlus, Shield, BarChart3, Users, Star, 
  Building2, ChevronRight, Sparkles, Lock, Eye,
  Award, Zap
} from 'lucide-react';
import api from '../services/api';
import './Home.css';

function CountUpNumber({ end, duration = 2000, suffix = '', decimals = 0 }) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);
  const visible = useRef(false);
  const current = useRef(0);
  const frame = useRef(null);

  useEffect(() => {
    // Animate from the value currently shown to `end`. This also runs again when `end`
    // changes after the section is already visible (e.g. the API answered late).
    const animateTo = () => {
      cancelAnimationFrame(frame.current);
      const start = current.current;
      const startTime = Date.now();
      const step = () => {
        const progress = Math.min((Date.now() - startTime) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const value = start + (end - start) * eased;
        current.current = progress < 1 ? value : end;
        setCount(current.current);
        if (progress < 1) frame.current = requestAnimationFrame(step);
      };
      step();
    };

    if (visible.current) {
      animateTo();
      return () => cancelAnimationFrame(frame.current);
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !visible.current) {
          visible.current = true;
          animateTo();
        }
      },
      { threshold: 0.3 }
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [end, duration]);

  const shown = decimals > 0 ? count.toFixed(decimals) : Math.floor(count);
  return <span ref={ref}>{shown}{suffix}</span>;
}
import { useAuth } from '../context/AuthContext';

export default function Home() {
  const { isStudent } = useAuth();
  const [stats, setStats] = useState({ feedbacks: 0, teachers: 0, departments: 0, avgRating: null });

  useEffect(() => {
    const fetchStats = async () => {
      try {
        // Public aggregate numbers only; individual teacher ratings are admin-only.
        const res = await api.get('/teachers/stats');
        setStats({
          departments: res.data.departments || 0,
          teachers: res.data.teachers || 0,
          feedbacks: res.data.feedbacks || 0,
          avgRating: typeof res.data.avgRating === 'number' && res.data.avgRating > 0 ? res.data.avgRating : null,
        });
      } catch {
        // Keep the zero values rather than showing invented numbers.
      }
    };
    fetchStats();
  }, []);


  return (
    <div className="home-page">
      {/* Hero Section */}
      <section className="hero">
        <div className="hero-bg-effects">
          <div className="hero-orb hero-orb-1" />
          <div className="hero-orb hero-orb-2" />
          <div className="hero-orb hero-orb-3" />
          <div className="hero-grid-pattern" />
        </div>

        <div className="container hero-content">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7 }}
            className="hero-text"
          >
            <div className="hero-badge">
              <Sparkles size={14} />
              <span>Anonymous & Secure</span>
            </div>
            <h1 className="hero-title font-display">
              Student{' '}
              <span className="text-gradient">Feedback</span>
              <span className="hero-dept-title">
                Department of Electronics and Telecommunication Engineering
              </span>
            </h1>
            <p className="hero-subtitle">
              Your voice matters. Share honest, anonymous feedback about your courses and teachers 
              to help improve the quality of education in the Department of Electronics and 
              Telecommunication Engineering.
            </p>
            <div className="hero-actions">
              <Link to="/feedback" className="btn btn-primary btn-lg" id="hero-cta">
                <MessageSquarePlus size={20} />
                Give Feedback
                <ChevronRight size={18} />
              </Link>
              {!isStudent && (
                <Link to="/login" className="btn btn-glass btn-lg" id="hero-admin">
                  <BarChart3 size={18} />
                  Admin Panel
                </Link>
              )}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="hero-visual"
          >
            <div className="hero-card-stack">
              <div className="hero-floating-card card-2">
                <Shield size={20} className="hero-card-icon emerald" />
                <div>
                  <span className="hero-card-value">100%</span>
                  <span className="hero-card-label">Anonymous</span>
                </div>
              </div>
              <div className="hero-logo-orbit" />
              <div className="hero-central-graphic">
                <img src="/ruet-logo.png" alt="Department of Electronics and Telecommunication Engineering Logo" className="hero-logo-img" />
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Stats Section */}
      <section className="stats-section">
        <div className="container">
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon-wrap" style={{ background: 'var(--ruet-gold-dim)' }}>
                <MessageSquarePlus size={24} style={{ color: 'var(--ruet-gold)' }} />
              </div>
              <div className="stat-value font-display">
                <CountUpNumber end={stats.feedbacks} suffix="+" />
              </div>
              <div className="stat-label">Feedbacks Received</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon-wrap" style={{ background: 'var(--ruet-emerald-dim)' }}>
                <Users size={24} style={{ color: 'var(--ruet-emerald)' }} />
              </div>
              <div className="stat-value font-display">
                <CountUpNumber end={stats.teachers} suffix="+" />
              </div>
              <div className="stat-label">Teachers Listed</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon-wrap" style={{ background: 'rgba(99, 102, 241, 0.15)' }}>
                <Building2 size={24} style={{ color: '#818CF8' }} />
              </div>
              <div className="stat-value font-display">
                <CountUpNumber end={stats.departments} />
              </div>
              <div className="stat-label">Departments</div>
            </div>
            <div className="stat-card">
              <div className="stat-icon-wrap" style={{ background: 'rgba(244, 63, 94, 0.15)' }}>
                <Star size={24} style={{ color: '#F43F5E' }} />
              </div>
              <div className="stat-value font-display">
                {stats.avgRating !== null
                  ? <CountUpNumber end={stats.avgRating} suffix="/5" decimals={1} />
                  : <span>&ndash;/5</span>}
              </div>
              <div className="stat-label">Avg Satisfaction</div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="section how-it-works">
        <div className="container">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="section-header"
          >
            <span className="section-badge badge badge-gold">
              <Zap size={12} />
              Simple Process
            </span>
            <h2 className="section-title font-display">
              How It <span className="text-gradient">Works</span>
            </h2>
            <p className="section-subtitle">
              Three easy steps to make your voice heard — completely anonymous.
            </p>
          </motion.div>

          <div className="steps-grid">
            {[
              {
                step: '01',
                icon: <Building2 size={28} />,
                title: 'Select Course & Teacher',
                desc: 'Select your assigned course and faculty member in the Department of Electronics and Telecommunication Engineering.',
                color: 'var(--ruet-gold)',
              },
              {
                step: '02',
                icon: <Star size={28} />,
                title: 'Rate & Comment',
                desc: 'Provide ratings on teaching quality, communication, helpfulness, and leave optional comments.',
                color: 'var(--ruet-emerald)',
              },
              {
                step: '03',
                icon: <BarChart3 size={28} />,
                title: 'Impact Analytics',
                desc: 'Your feedback contributes to comprehensive analytics that help improve education quality.',
                color: '#818CF8',
              },
            ].map((item, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 }}
                className="step-card glass-card"
              >
                <div className="step-number" style={{ color: item.color }}>
                  {item.step}
                </div>
                <div className="step-icon" style={{ color: item.color }}>
                  {item.icon}
                </div>
                <h3 className="step-title">{item.title}</h3>
                <p className="step-desc">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Trust Section */}
      <section className="section trust-section">
        <div className="container">
          <div className="trust-grid">
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="trust-content"
            >
              <span className="section-badge badge badge-emerald">
                <Lock size={12} />
                Privacy First
              </span>
              <h2 className="section-title font-display">
                Your Feedback is{' '}
                <span className="text-gradient-emerald">100% Anonymous</span>
              </h2>
              <p className="section-subtitle" style={{ textAlign: 'left' }}>
                We take your privacy seriously. Your student identity is strictly protected and 
                never linked to your evaluation responses, ensuring 100% candid feedback.
              </p>
              <motion.div 
                className="trust-features"
                variants={{
                  hidden: { opacity: 0 },
                  show: {
                    opacity: 1,
                    transition: { staggerChildren: 0.15 }
                  }
                }}
                initial="hidden"
                whileInView="show"
                viewport={{ once: true, margin: "-50px" }}
              >
                {[
                  { icon: <Shield size={18} />, text: 'Strict student identity protection' },
                  { icon: <Lock size={18} />, text: 'Confidential evaluation responses' },
                  { icon: <Eye size={18} />, text: 'No IP tracking or browser fingerprinting' },
                  { icon: <Award size={18} />, text: 'End-to-end anonymous submissions' },
                ].map((item, i) => (
                  <motion.div 
                    key={i} 
                    className="trust-feature"
                    variants={{
                      hidden: { opacity: 0, x: -20 },
                      show: { opacity: 1, x: 0, transition: { type: "spring", stiffness: 100 } }
                    }}
                    whileHover={{ x: 8, scale: 1.01 }}
                  >
                    <div className="trust-feature-icon">{item.icon}</div>
                    <span>{item.text}</span>
                  </motion.div>
                ))}
              </motion.div>
              <Link to="/feedback" className="btn btn-primary btn-lg" style={{ marginTop: '1.5rem' }}>
                <MessageSquarePlus size={18} />
                Start Giving Feedback
              </Link>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.8, rotate: -5 }}
              whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 60, delay: 0.2 }}
              viewport={{ once: true }}
              className="trust-visual"
            >
              <motion.div 
                className="trust-shield-graphic"
                animate={{ y: [0, -10, 0] }}
                transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                whileHover={{ scale: 1.05 }}
              >
                <div className="shield-outer">
                  <div className="shield-inner">
                    <Shield size={48} />
                  </div>
                </div>
                <div className="shield-ring ring-1" />
                <div className="shield-ring ring-2" />
                <div className="shield-ring ring-3" />
              </motion.div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="cta-section">
        <div className="container">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            className="cta-card"
          >
            <h2 className="cta-title font-display">
              Ready to Make a <span className="text-gradient">Difference</span>?
            </h2>
            <p className="cta-subtitle">
              Your honest feedback helps teachers grow and improves education for everyone in the Department of Electronics and Telecommunication Engineering.
            </p>
            <Link to="/feedback" className="btn btn-primary btn-lg">
              <MessageSquarePlus size={20} />
              Give Feedback Now
              <ChevronRight size={18} />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}
