import { useEffect, useState } from 'react';
import {
  Megaphone, Plus, Pencil, Trash2, Loader2, Check, Hourglass, CircleCheck, Repeat, Activity, X,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import './FeedbackInsights.css';
import './EarlyWarnings.css';

const THEME_OPTIONS = [
  ['teaching', 'Teaching & explanation'], ['pace', 'Pace of teaching'], ['content', 'Course content & syllabus'],
  ['materials', 'Study materials'], ['assessment', 'Exams & assessment'], ['lab', 'Lab & practical work'],
  ['facilities', 'Classroom & facilities'], ['punctuality', 'Punctuality & regularity'],
  ['support', 'Teacher support & behaviour'], ['workload', 'Workload & assignments'], ['other', 'Other'],
];
const STATUS_LABEL = { planned: 'Planned', in_progress: 'In progress', done: 'Done' };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** What happened to complaints about the theme after a change was marked as done. */
function EffectBadge({ effect }) {
  if (!effect) return null;
  const { verdict, before, after } = effect;
  if (verdict === 'too_early') {
    return (
      <span className="ew-effect neutral" title="Complaints are compared once enough students have commented since the change">
        <Hourglass size={13} /> Waiting for feedback: {after.n} of {effect.needed} responses since the change
      </span>
    );
  }
  if (verdict === 'improved') {
    return (
      <span className="ew-effect positive">
        <CircleCheck size={13} /> Complaints fell from {before.share}% to {after.share}%
        {effect.significant ? ' (significant)' : ''}
      </span>
    );
  }
  if (verdict === 'still_raised') {
    return (
      <span className="ew-effect negative">
        <Repeat size={13} /> Still raised by {after.share}% of students (was {before.share}%)
      </span>
    );
  }
  return (
    <span className="ew-effect neutral">
      <Activity size={13} /> Raised by {before.share}% before, {after.share}% since
    </span>
  );
}

/** One "You said, we did" update. mode: 'teacher' | 'student' | 'admin'. */
export function ActionCard({ action: a, mode = 'student', onStatus, onEdit, onDelete, busy }) {
  const date = a.status === 'done' && a.doneAt ? `Done ${fmtDate(a.doneAt)}` : `Posted ${fmtDate(a.createdAt)}`;
  return (
    <li className="ew-action">
      <div className="ew-action-top">
        <span className="fi-chip">{a.themeLabel}</span>
        {mode !== 'student' && a.effect && <EffectBadge effect={a.effect} />}
        <span className={`ew-status ${a.status}`}>{STATUS_LABEL[a.status]}</span>
      </div>
      {mode !== 'teacher' && (
        <div className="ew-action-course">
          <strong>{[a.courseCode, a.courseName].filter(Boolean).join(' · ')}</strong>
          {a.teacher?.name && <span className="fi-muted"> · {a.teacher.name}</span>}
          {mode === 'admin' && a.department?.code && <span className="fi-muted"> · {a.department.code}</span>}
        </div>
      )}
      <dl className="ew-said">
        <div><dt>You said</dt><dd>{a.issue}</dd></div>
        <div><dt>We did</dt><dd>{a.action}</dd></div>
      </dl>
      <div className="ew-action-foot">
        <span className="fi-muted">{date}</span>
        {mode === 'teacher' && (
          <div className="ew-action-tools">
            <select className="form-input ew-select" value={a.status} disabled={busy}
              onChange={e => onStatus(a, e.target.value)} aria-label="Status">
              {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button type="button" className="fi-icon-btn" onClick={() => onEdit(a)} title="Edit" aria-label="Edit update">
              <Pencil size={14} />
            </button>
            <button type="button" className="fi-icon-btn" onClick={() => onDelete(a)} title="Delete" aria-label="Delete update">
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {mode === 'admin' && (
          <button type="button" className="fi-icon-btn" onClick={() => onDelete(a)} disabled={busy}
            title="Remove this update" aria-label="Remove update">
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </li>
  );
}

const EMPTY_FORM = { theme: 'other', issue: '', action: '', status: 'planned' };

/**
 * Teacher course page: post and manage "You said, we did" updates.
 * `prefill` ({ theme, issue }) opens the form, e.g. from "Respond" next to a top issue.
 */
export default function CourseActions({ courseName, prefill = null, sectionRef }) {
  const toast = useToast();
  const base = `/teacher-auth/course-feedback/${encodeURIComponent(courseName)}/actions`;
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);       // null = closed
  const [editing, setEditing] = useState(null); // id of the update being edited
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(base)
      .then(res => { if (alive) setActions(res.data); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [base]);

  // A new prefill (e.g. "Respond" next to a top issue) opens the form with it.
  const [seenPrefill, setSeenPrefill] = useState(null);
  if (prefill !== seenPrefill) {
    setSeenPrefill(prefill);
    if (prefill) {
      setEditing(null);
      setForm({ ...EMPTY_FORM, theme: prefill.theme || 'other', issue: prefill.issue || '' });
    }
  }

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        const res = await api.put(`/teacher-auth/actions/${editing}`, form);
        setActions(list => list.map(a => (a._id === editing ? res.data : a)));
        toast.success('Update saved');
      } else {
        const res = await api.post(base, form);
        setActions(list => [res.data, ...list]);
        toast.success('Posted. Students of this course can now see it.');
      }
      setForm(null);
      setEditing(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (a, status) => {
    setSaving(true);
    try {
      const res = await api.put(`/teacher-auth/actions/${a._id}`, { status });
      setActions(list => list.map(x => (x._id === a._id ? res.data : x)));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not change the status');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a) => {
    if (!window.confirm('Delete this update? Students will no longer see it.')) return;
    try {
      await api.delete(`/teacher-auth/actions/${a._id}`);
      setActions(list => list.filter(x => x._id !== a._id));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete');
    }
  };

  const edit = (a) => {
    setEditing(a._id);
    setForm({ theme: a.theme, issue: a.issue, action: a.action, status: a.status });
  };

  return (
    <section ref={sectionRef} className="fi-root fi-card ew-root" aria-labelledby="ew-actions-title">
      <header className="fi-header">
        <div>
          <h3 id="ew-actions-title" className="fi-title font-display"><Megaphone size={18} /> You said, we did</h3>
          <p className="fi-headline">
            Tell students what you changed because of their feedback. Students taking this course see these
            updates on their dashboard. No student is named.
          </p>
        </div>
        {!form && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setForm({ ...EMPTY_FORM }); }}>
            <Plus size={15} /> New update
          </button>
        )}
      </header>

      {form && (
        <form className="ew-form" onSubmit={save}>
          <div className="ew-form-row">
            <label>
              <span>Topic</span>
              <select className="form-input" value={form.theme} onChange={e => setForm({ ...form, theme: e.target.value })}>
                {THEME_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>
              <span>Status</span>
              <select className="form-input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>
          <label>
            <span>You said <em className="fi-muted">(what students raised, in your own words)</em></span>
            <input className="form-input" value={form.issue} maxLength={200} required minLength={3}
              placeholder="e.g. Not enough oscilloscopes in the lab"
              onChange={e => setForm({ ...form, issue: e.target.value })} />
          </label>
          <label>
            <span>We did <em className="fi-muted">(the change, or what is planned)</em></span>
            <textarea className="form-input" rows={3} value={form.action} maxLength={600} required minLength={3}
              placeholder="e.g. Six new oscilloscopes were bought; lab groups are now 3 students"
              onChange={e => setForm({ ...form, action: e.target.value })} />
            <small className="fi-muted">{form.action.length}/600</small>
          </label>
          <div className="ew-form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {editing ? 'Save changes' : 'Post update'}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { setForm(null); setEditing(null); }}>
              <X size={14} /> Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="fi-loading"><Loader2 size={16} className="spin" /> Loading…</p>
      ) : actions.length === 0 ? (
        !form && <p className="fi-empty">No updates yet. Use <strong>Respond</strong> next to a top issue above, or <strong>New update</strong>.</p>
      ) : (
        <ul className="ew-actions">
          {actions.map(a => (
            <ActionCard key={a._id} action={a} mode="teacher" busy={saving}
              onStatus={changeStatus} onEdit={edit} onDelete={remove} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Student dashboard: updates for the student's courses. Renders nothing when there are none. */
export function StudentActions() {
  const [actions, setActions] = useState([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    api.get('/feedback/my-actions').then(res => { if (alive) setActions(res.data || []); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (actions.length === 0) return null;
  const shown = all ? actions : actions.slice(0, 4);
  return (
    <section className="fi-root fi-card ew-root ew-student" aria-labelledby="ew-student-title">
      <header className="fi-header">
        <div>
          <h3 id="ew-student-title" className="fi-title font-display"><Megaphone size={18} /> You said, we did</h3>
          <p className="fi-headline">Changes your teachers made because of student feedback. Your feedback stays anonymous.</p>
        </div>
      </header>
      <ul className="ew-actions">
        {shown.map(a => <ActionCard key={a._id} action={a} mode="student" />)}
      </ul>
      {actions.length > 4 && (
        <button type="button" className="ew-link-btn" onClick={() => setAll(v => !v)}>
          {all ? 'Show fewer' : `Show all ${actions.length}`}
        </button>
      )}
    </section>
  );
}

/** Admin dashboard: every update, with what happened afterwards. */
export function AdminActions({ department = '' }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = department ? `/admin/actions?department=${department}` : '/admin/actions';

  useEffect(() => {
    let alive = true;
    api.get(url).then(res => { if (alive) setData(res.data); }).catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [url]);

  const remove = async (a) => {
    if (!window.confirm(`Remove this update by ${a.teacher?.name || 'the teacher'}? Students will no longer see it.`)) return;
    setBusy(true);
    try {
      await api.delete(`/admin/actions/${a._id}`);
      setData(d => ({ ...d, actions: d.actions.filter(x => x._id !== a._id),
        counts: { ...d.counts, [a.status]: Math.max(0, (d.counts[a.status] || 1) - 1) } }));
      toast.success('Update removed');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not remove');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;
  const shown = all ? data.actions : data.actions.slice(0, 4);
  return (
    <section className="fi-root fi-card ew-root" aria-labelledby="ew-admin-actions-title">
      <header className="fi-header">
        <div>
          <h3 id="ew-admin-actions-title" className="fi-title font-display"><Megaphone size={18} /> You said, we did</h3>
          <p className="fi-headline">
            What teachers changed because of student feedback, and whether complaints fell afterwards.
          </p>
        </div>
        <div className="ew-counts">
          <span className="ew-status planned">{data.counts.planned} planned</span>
          <span className="ew-status in_progress">{data.counts.in_progress} in progress</span>
          <span className="ew-status done">{data.counts.done} done</span>
        </div>
      </header>
      {data.actions.length === 0 ? (
        <p className="fi-empty">No teacher has posted an update yet.</p>
      ) : (
        <ul className="ew-actions ew-actions-grid">
          {shown.map(a => <ActionCard key={a._id} action={a} mode="admin" busy={busy} onDelete={remove} />)}
        </ul>
      )}
      {data.actions.length > 4 && (
        <button type="button" className="ew-link-btn" onClick={() => setAll(v => !v)}>
          {all ? 'Show fewer' : `Show all ${data.actions.length}`}
        </button>
      )}
    </section>
  );
}
