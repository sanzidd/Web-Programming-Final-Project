import { useEffect, useState } from 'react';
import { FlaskConical, Loader2, Sparkles, Trash2, X } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import './DemoData.css';

const seriesLabel = (s) => (/^(all|\*)?$/i.test(String(s || '').trim()) ? 'All series' : `Series ${s}`);

/** Admin: add realistic demo feedback to up to 5 courses, or remove it again. */
export default function DemoDataModal({ onClose, onChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState([]);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get('/admin/demo-data')
      .then(res => {
        if (!alive) return;
        setStatus(res.data);
        setSelected(res.data.suggested || []);
      })
      .catch(err => { if (alive) setError(err.response?.data?.message || 'Could not load the demo data status.'); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !working) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, working]);

  const max = status?.maxCourses || 5;
  const perCourse = status?.perCourse || 60;
  const toggle = (id) => setSelected(s => (s.includes(id) ? s.filter(x => x !== id) : s.length >= max ? s : [...s, id]));

  const run = async (request) => {
    setWorking(true);
    try {
      const res = await request();
      toast.success(res.data.message);
      onChanged?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Something went wrong. Please try again.');
      setWorking(false);
    }
  };

  const add = () => run(() => api.post('/admin/demo-data', { assignmentIds: selected }));
  const remove = () => {
    const ok = window.confirm(
      `Remove all demo data?\n\nThis deletes the ${status.students} demo students, ${status.feedbacks} demo feedbacks `
      + `and ${status.actions || 0} demo teacher updates. Real students, feedback and courses are not touched.`
    );
    if (ok) run(() => api.delete('/admin/demo-data'));
  };

  return (
    <div className="dd-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !working) onClose(); }}>
      <div className="dd-modal glass-card" role="dialog" aria-modal="true" aria-labelledby="dd-title">
        <header className="dd-head">
          <h3 id="dd-title" className="font-display"><FlaskConical size={20} /> Demo Data</h3>
          <button type="button" className="dd-close" onClick={onClose} disabled={working} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {!status && !error && <p className="dd-muted dd-loading"><Loader2 size={16} className="dd-spin" /> Loading…</p>}
        {error && <p className="dd-error">{error}</p>}

        {status?.active && (
          <>
            <p className="dd-text">
              Demo data is loaded: <strong>{status.students}</strong> demo students, <strong>{status.feedbacks}</strong> feedbacks
              {status.pastFeedbacks > 0 && <> ({status.pastFeedbacks} of them from the previous term)</>}
              {status.actions > 0 && <> and <strong>{status.actions}</strong> teacher updates</>}.
            </p>
            <ul className="dd-loaded">
              {status.courses.map(c => (
                <li key={c.assignment}>
                  <span><strong>{c.courseCode}</strong> {c.courseName}</span>
                  <small>
                    {[c.teacher, `${c.feedbacks} feedbacks`, c.pastFeedbacks ? `${c.pastFeedbacks} from the previous term` : '']
                      .filter(Boolean).join(' · ')}
                  </small>
                </li>
              ))}
            </ul>
            <p className="dd-note">
              Removing it deletes only the demo students, their feedback and the demo teacher updates.
              Real students, feedback and courses are not touched.
            </p>
            <div className="dd-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={working}>Close</button>
              <button type="button" className="btn dd-danger" onClick={remove} disabled={working}>
                {working ? <Loader2 size={15} className="dd-spin" /> : <Trash2 size={15} />} Remove demo data
              </button>
            </div>
          </>
        )}

        {status && !status.active && (
          <>
            <p className="dd-text">
              Adds {perCourse} demo students and one feedback from each of them to every course you choose (up to {max}).
              Every comment is different, in English or Banglish, and the ratings match the comments.
              It also adds feedback from the previous term for the same courses and a few &quot;You said, we did&quot; updates from
              their teachers, so Early Warnings have a previous term to compare with.
            </p>
            {status.candidates.length === 0 ? (
              <p className="dd-note">No course is assigned yet. Assign a course to a teacher in the Assignments tab first.</p>
            ) : (
              <>
                <div className="dd-pick-head">
                  <span>Courses</span>
                  <span className="dd-muted">{selected.length} of {max} selected</span>
                </div>
                <ul className="dd-courses">
                  {status.candidates.map(c => {
                    const on = selected.includes(c._id);
                    const off = !on && selected.length >= max;
                    return (
                      <li key={c._id}>
                        <label className={`dd-course${on ? ' on' : ''}${off ? ' off' : ''}`}>
                          <input type="checkbox" checked={on} disabled={off || working} onChange={() => toggle(c._id)} />
                          <span>
                            <span className="dd-course-name"><strong>{c.courseCode}</strong> {c.courseName}</span>
                            <small>{c.teacher.name} · {c.department.code} · {seriesLabel(c.series)}{c.lab ? ' · Sessional' : ''}</small>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            <p className="dd-note">
              Demo students cannot log in. You can remove all demo data again here in one step; real students,
              feedback and teacher updates are not changed.
            </p>
            <div className="dd-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={working}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={add} disabled={working || selected.length === 0}>
                {working ? <Loader2 size={15} className="dd-spin" /> : <Sparkles size={15} />}
                {working ? ' Adding…' : ` Add ${selected.length * perCourse} demo feedbacks`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
