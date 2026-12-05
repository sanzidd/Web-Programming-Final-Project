import { useEffect, useState } from 'react';
import { BrainCircuit, Loader2 } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import FeedbackInsights from './FeedbackInsights';

/** Admin view of Feedback Intelligence: whole university or one department. */
export default function AdminInsights({ departments = [] }) {
  const toast = useToast();
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = () => api.get('/admin/nlp/status')
    .then(res => setStatus(res.data))
    .catch(() => setStatus(null));

  useEffect(() => {
    let alive = true;
    api.get('/admin/nlp/status').then(res => { if (alive) setStatus(res.data); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const analysePending = async () => {
    setBusy(true);
    try {
      const res = await api.post('/admin/nlp/reanalyze', { scope: 'pending' });
      toast.success(res.data.message);
      setTimeout(loadStatus, 4000);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not start the analysis');
    } finally {
      setBusy(false);
    }
  };

  const withFeedback = departments.filter(d => d.feedbackCount > 0 && d.department?._id);
  const selected = withFeedback.find(d => d.department._id === department);
  const endpoint = department ? `/admin/insights?department=${department}` : '/admin/insights';
  const a = status?.analysis;
  const waiting = a ? a.pending + a.failed : 0;
  const serviceText = !status
    ? 'Status unavailable'
    : !status.configured
      ? 'Not configured'
      : status.service?.status === 'ok' ? `Online (v${status.service.version})` : 'Asleep or unreachable';

  return (
    <div className="fi-admin">
      <div className="fi-admin-bar">
        <label className="fi-admin-filter">
          <span>Comments from</span>
          <select className="form-input" value={department} onChange={e => setDepartment(e.target.value)}>
            <option value="">All departments</option>
            {withFeedback.map(d => (
              <option key={d.department._id} value={d.department._id}>
                {d.department.code} ({d.feedbackCount})
              </option>
            ))}
          </select>
        </label>
        <div className="fi-admin-status">
          <BrainCircuit size={15} />
          <span>Analysis service: <strong>{serviceText}</strong></span>
          {a && <span className="fi-muted">· {a.done + a.no_text} analysed, {waiting} waiting</span>}
          {status?.configured && waiting > 0 && (
            <button type="button" className="btn btn-outline btn-sm" onClick={analysePending} disabled={busy}>
              {busy ? <Loader2 size={14} className="spin" /> : null} Analyse waiting
            </button>
          )}
        </div>
      </div>
      <FeedbackInsights key={endpoint} endpoint={endpoint}
        scopeLabel={selected ? selected.department.name : 'All departments'} />
    </div>
  );
}
