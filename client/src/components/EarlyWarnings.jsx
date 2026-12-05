import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Radar, TrendingDown, TrendingUp, MessageSquareWarning, Tag, Users, Repeat, CircleCheck,
  TriangleAlert, Loader2, RefreshCw, ShieldCheck, Activity,
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from 'recharts';
import api from '../services/api';
import { AdminActions } from './CourseActions';
import './FeedbackInsights.css';
import './EarlyWarnings.css';

const SEVERITY_LABEL = { high: 'Urgent', medium: 'Watch', positive: 'Good news' };
const KIND_ICON = {
  rating_drop: TrendingDown,
  rating_rise: TrendingUp,
  negative_rise: MessageSquareWarning,
  negative_fall: TrendingUp,
  emerging_issue: Tag,
  widespread_issue: Tag,
  low_rating: TrendingDown,
  low_participation: Users,
  still_raised: Repeat,
  issue_improved: CircleCheck,
};

const courseLink = (name) => `/teacher/course/${encodeURIComponent(name)}`;

/** List of early-warning alerts. */
export function AlertList({ alerts, showCourse = true, showTeacher = false, linkCourses = false, limit = 0 }) {
  const [all, setAll] = useState(false);
  if (!alerts?.length) return null;
  const shown = limit && !all ? alerts.slice(0, limit) : alerts;
  return (
    <>
      <ul className="ew-alerts">
        {shown.map(a => {
          const Icon = KIND_ICON[a.kind] || TriangleAlert;
          const course = [a.courseCode, a.courseName].filter(Boolean).join(' · ');
          return (
            <li key={a.id} className={`ew-alert ${a.severity}`}>
              <span className="ew-alert-icon"><Icon size={16} /></span>
              <div className="ew-alert-body">
                <div className="ew-alert-top">
                  <strong>{a.title}</strong>
                  <span className={`ew-sev ${a.severity}`}>{SEVERITY_LABEL[a.severity]}</span>
                </div>
                <p>{a.detail}</p>
                <div className="ew-alert-meta">
                  {showCourse && course && (linkCourses
                    ? <Link to={courseLink(a.courseName)}>{course}</Link>
                    : <span>{course}</span>)}
                  {showTeacher && a.teacher?.name && <span>{a.teacher.name}</span>}
                  {showTeacher && a.department?.code && <span>{a.department.code}</span>}
                  <span>{a.term}</span>
                  {a.evidence?.pText && <span title="Statistical test used for this alert">{a.evidence.test}, {a.evidence.pText}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {limit > 0 && alerts.length > limit && (
        <button type="button" className="ew-link-btn" onClick={() => setAll(v => !v)}>
          {all ? 'Show fewer' : `Show all ${alerts.length}`}
        </button>
      )}
    </>
  );
}

function Counts({ counts }) {
  if (!counts) return null;
  return (
    <div className="ew-counts">
      {['high', 'medium', 'positive'].map(k => (
        <span key={k} className={`ew-sev ${k}`}>{counts[k] || 0} {SEVERITY_LABEL[k].toLowerCase()}</span>
      ))}
    </div>
  );
}

/** Rating and share of negative comments, term by term. */
export function TrendChart({ terms }) {
  if (!terms?.length) return <p className="fi-empty">No feedback yet.</p>;
  const data = terms.map(t => ({
    term: t.label,
    rating: t.avgRating > 0 ? t.avgRating : null,
    negative: t.negativeShare,
  }));
  return (
    <div className="ew-trend">
      {terms.length > 1 ? (
        <div className="ew-chart" role="img"
          aria-label={terms.map(t => `${t.label}: rating ${t.avgRating}, ${t.negativeShare ?? 0}% negative comments`).join('; ')}>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.25)" />
              <XAxis dataKey="term" tick={{ fill: '#94A3B8', fontSize: 12 }} tickLine={false} />
              <YAxis yAxisId="rating" domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fill: '#94A3B8', fontSize: 12 }} tickLine={false} />
              <YAxis yAxisId="neg" orientation="right" domain={[0, 100]} unit="%" tick={{ fill: '#94A3B8', fontSize: 12 }} tickLine={false} />
              <Tooltip contentStyle={{ background: '#1A1F36', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, color: '#fff' }}
                formatter={(v, name) => (name === 'Negative comments' ? [`${v}%`, name] : [v, name])} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line yAxisId="rating" type="monotone" dataKey="rating" name="Overall rating (1–5)" stroke="#C8922A" strokeWidth={2.5} dot={{ r: 4 }} connectNulls />
              <Line yAxisId="neg" type="monotone" dataKey="negative" name="Negative comments" stroke="#E5484D" strokeWidth={2.5} dot={{ r: 4 }} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="fi-empty">The chart appears once there is feedback from a second term to compare with.</p>
      )}
      <div className="ew-table-wrap">
        <table className="ew-table">
          <thead>
            <tr><th>Term</th><th>Responses</th><th>Rating</th><th>Negative comments</th><th>Main issue</th></tr>
          </thead>
          <tbody>
            {[...terms].reverse().map(t => (
              <tr key={t.key}>
                <td>{t.label}</td>
                <td>{t.responses}</td>
                <td>{t.avgRating > 0 ? t.avgRating.toFixed(2) : '–'}</td>
                <td>{t.negativeShare === null ? '–' : `${t.negativeShare}%`}</td>
                <td>{t.topIssues?.[0] ? `${t.topIssues[0].label} (${t.topIssues[0].share}%)` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function useFetch(url) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const load = useCallback(() => api.get(url)
    .then(res => setState({ data: res.data, loading: false, error: '' }))
    .catch(err => setState({ data: null, loading: false, error: err.response?.data?.message || 'Could not load early warnings.' })), [url]);
  useEffect(() => {
    let alive = true;
    api.get(url)
      .then(res => { if (alive) setState({ data: res.data, loading: false, error: '' }); })
      .catch(err => { if (alive) setState({ data: null, loading: false, error: err.response?.data?.message || 'Could not load early warnings.' }); });
    return () => { alive = false; };
  }, [url]);
  return { ...state, reload: load };
}

function Loading({ text }) {
  return <section className="fi-root fi-card fi-loading"><Loader2 size={18} className="spin" /> {text}</section>;
}

const FOOTNOTE = 'Terms are half-years (Jan–Jun, Jul–Dec). A change is reported only when it is large and unlikely '
  + "to be chance (Welch's t-test for ratings, Fisher's exact test for shares of comments, p < 0.05).";

/** Teacher course page: trend over terms and the alerts for this course. */
export default function CourseTrends({ courseName }) {
  const { data, loading, error } = useFetch(`/teacher-auth/course-feedback/${encodeURIComponent(courseName)}/trends`);
  if (loading) return <Loading text="Checking trends…" />;
  if (error || !data) return null;
  return (
    <section className="fi-root fi-card ew-root" aria-labelledby="ew-course-title">
      <header className="fi-header">
        <div>
          <h3 id="ew-course-title" className="fi-title font-display"><Activity size={18} /> Trends &amp; early warnings</h3>
          <p className="fi-headline">How this course is doing compared with earlier terms.</p>
        </div>
        <Counts counts={data.counts} />
      </header>
      {data.alerts.length > 0
        ? <AlertList alerts={data.alerts} showCourse={false} />
        : <p className="ew-ok"><ShieldCheck size={16} /> No warnings: nothing unusual in this course&apos;s feedback.</p>}
      <TrendChart terms={data.terms} />
      <p className="fi-footnote">{FOOTNOTE}</p>
    </section>
  );
}

/** Teacher dashboard: alerts across all of the teacher's courses. */
export function TeacherAlerts() {
  const { data, loading, error } = useFetch('/teacher-auth/alerts');
  if (loading || error || !data) return null;
  return (
    <section className="fi-root fi-card ew-root" aria-labelledby="ew-teacher-title">
      <header className="fi-header">
        <div>
          <h3 id="ew-teacher-title" className="fi-title font-display"><Radar size={18} /> Early warnings</h3>
          <p className="fi-headline">Changes in your feedback that may need attention, checked against earlier terms.</p>
        </div>
        <Counts counts={data.counts} />
      </header>
      {data.alerts.length > 0
        ? <AlertList alerts={data.alerts} linkCourses limit={4} />
        : <p className="ew-ok"><ShieldCheck size={16} /> No warnings: nothing unusual in your recent feedback.</p>}
    </section>
  );
}

/** Admin dashboard: alerts across the university or one department, plus every "You said, we did" update. */
export function AdminEarlyWarnings({ departments = [] }) {
  const [department, setDepartment] = useState('');
  const url = department ? `/admin/alerts?department=${department}` : '/admin/alerts';
  const { data, loading, error, reload } = useFetch(url);
  const withFeedback = departments.filter(d => d.feedbackCount > 0 && d.department?._id);
  const selected = withFeedback.find(d => d.department._id === department);

  return (
    <div className="ew-admin">
      <section className="fi-root fi-card ew-root" aria-labelledby="ew-admin-title">
        <header className="fi-header">
          <div>
            <h3 id="ew-admin-title" className="fi-title font-display">
              <Radar size={18} /> Early warnings
              <span className="fi-scope">{selected ? selected.department.name : 'All departments'}</span>
            </h3>
            <p className="fi-headline">
              Courses whose ratings or comments changed noticeably{data?.currentTerm ? ` (current term: ${data.currentTerm})` : ''},
              and courses with few responses close to the deadline.
            </p>
          </div>
          <div className="fi-header-side">
            <select className="form-input ew-select" value={department} onChange={e => setDepartment(e.target.value)}
              aria-label="Department">
              <option value="">All departments</option>
              {withFeedback.map(d => (
                <option key={d.department._id} value={d.department._id}>{d.department.code}</option>
              ))}
            </select>
            <button type="button" className="fi-icon-btn" onClick={reload} title="Refresh" aria-label="Refresh early warnings">
              <RefreshCw size={15} />
            </button>
          </div>
        </header>
        {loading && <p className="fi-loading"><Loader2 size={16} className="spin" /> Checking trends…</p>}
        {error && <p className="fi-note"><TriangleAlert size={16} /> {error}</p>}
        {data && (
          <>
            <Counts counts={data.counts} />
            <div className="ew-admin-grid">
              <div>
                {data.alerts.length > 0
                  ? <AlertList alerts={data.alerts} showTeacher limit={6} />
                  : <p className="ew-ok"><ShieldCheck size={16} /> No warnings at the moment.</p>}
              </div>
              <div className="fi-panel">
                <h4 className="fi-panel-title">Term by term</h4>
                <TrendChart terms={data.terms} />
              </div>
            </div>
            <p className="fi-footnote">{FOOTNOTE}</p>
          </>
        )}
      </section>
      <AdminActions department={department} />
    </div>
  );
}
