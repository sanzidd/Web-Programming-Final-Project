import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkles, ThumbsUp, TriangleAlert, RefreshCw, Loader2, EyeOff, Languages, Info,
} from 'lucide-react';
import api from '../services/api';
import './FeedbackInsights.css';

const LANGUAGE_NAMES = { en: 'English', banglish: 'Banglish', mixed: 'Mixed', bn: 'Bangla' };
const pct = (n, total) => (total ? Math.round((100 * n) / total) : 0);

function SentimentBar({ sentiment }) {
  const total = sentiment.positive + sentiment.neutral + sentiment.negative;
  if (!total) return null;
  const parts = [
    { key: 'positive', label: 'Positive', n: sentiment.positive },
    { key: 'neutral', label: 'Neutral', n: sentiment.neutral },
    { key: 'negative', label: 'Negative', n: sentiment.negative },
  ];
  return (
    <div className="fi-sentiment">
      <div className="fi-sentiment-bar" role="img"
        aria-label={parts.map(p => `${p.label} ${pct(p.n, total)}%`).join(', ')}>
        {parts.filter(p => p.n > 0).map(p => (
          <span key={p.key} className={`fi-seg ${p.key}`} style={{ width: `${(100 * p.n) / total}%` }} />
        ))}
      </div>
      <div className="fi-legend">
        {parts.map(p => (
          <span key={p.key} className="fi-legend-item">
            <span className={`fi-dot ${p.key}`} />
            {p.label} <strong>{pct(p.n, total)}%</strong> <span className="fi-muted">({p.n})</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function ThemeList({ items, kind, onRespond }) {
  if (!items?.length) return <p className="fi-empty">Nothing stands out yet.</p>;
  const max = Math.max(...items.map(t => t[kind]));
  return (
    <ul className="fi-themes">
      {items.map(t => (
        <li key={t.theme}>
          <div className="fi-theme-row">
            <span>{t.label}</span>
            <span className="fi-muted">{t[kind]} of {t.mentions} mention{t.mentions === 1 ? '' : 's'}</span>
            {onRespond && (
              <button type="button" className="fi-respond" onClick={() => onRespond(t)}
                title="Tell students what you will change (You said, we did)">
                Respond
              </button>
            )}
          </div>
          <div className="fi-theme-track">
            <span className={`fi-theme-fill ${kind}`} style={{ width: `${Math.max(8, (100 * t[kind]) / max)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function SummaryList({ items, empty }) {
  if (!items?.length) return <p className="fi-empty">{empty}</p>;
  return (
    <ul className="fi-summary">
      {items.map((s, i) => (
        <li key={i}>
          <span className="fi-quote">&ldquo;{s.text}&rdquo;</span>
          {s.similar > 1 && <span className="fi-similar">+{s.similar - 1} similar</span>}
        </li>
      ))}
    </ul>
  );
}

/** Sentiment / theme tags shown under one comment (uses the stored per-comment analysis). */
export function CommentTags({ feedback, field }) {
  const info = (feedback?.nlp?.comments || []).find(c => c.field === field);
  if (!info || info.trivial) return null;
  return (
    <div className="fi-comment-tags">
      <span className={`fi-tag ${info.sentiment}`}>{info.sentiment}</span>
      {(info.themes || []).slice(0, 3).map(t => (
        <span key={t.theme} className="fi-chip">{t.label}</span>
      ))}
      {info.suggestion && <span className="fi-chip">Suggestion</span>}
      {info.flagged && (
        <span className="fi-tag flagged"><EyeOff size={12} /> Offensive words hidden</span>
      )}
    </div>
  );
}

export default function FeedbackInsights({ endpoint, title = 'Feedback Intelligence', scopeLabel, onRespond }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const retried = useRef(false);

  const fetchInsights = useCallback(() => api.get(endpoint).then(res => res.data), [endpoint]);

  const refresh = useCallback(() => fetchInsights()
    .then(d => { setData(d); setError(''); })
    .catch(err => setError(err.response?.data?.message || 'Could not load the comment analysis.'))
    .finally(() => setLoading(false)), [fetchInsights]);

  useEffect(() => {
    let alive = true;
    retried.current = false;
    fetchInsights()
      .then(d => { if (alive) { setData(d); setError(''); } })
      .catch(err => { if (alive) setError(err.response?.data?.message || 'Could not load the comment analysis.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [fetchInsights]);

  // The analysis service sleeps when idle (free hosting). Try once more after it has woken up.
  useEffect(() => {
    if (!data || retried.current || !data.configured || data.source === 'live') return undefined;
    retried.current = true;
    const timer = setTimeout(refresh, 30000);
    return () => clearTimeout(timer);
  }, [data, refresh]);

  if (loading) {
    return (
      <section className="fi-root fi-card fi-loading">
        <Loader2 size={18} className="spin" /> Analysing student comments…
      </section>
    );
  }

  if (error) {
    return (
      <section className="fi-root fi-card fi-note">
        <TriangleAlert size={16} /> {error}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setLoading(true); refresh(); }}>
          Retry
        </button>
      </section>
    );
  }

  if (!data) return null;

  if (!data.configured) {
    return (
      <section className="fi-root fi-card fi-note">
        <Info size={16} /> Automatic comment analysis is not switched on for this server.
      </section>
    );
  }

  const q = data.quality || {};
  const languages = Object.entries(data.languages || {}).filter(([, n]) => n > 0);
  const status = data.source === 'live'
    ? { cls: 'live', text: 'Up to date' }
    : data.source === 'saved'
      ? { cls: 'saved', text: `Last saved ${new Date(data.savedAt).toLocaleString()}` }
      : { cls: 'waking', text: 'Analysis service is starting, showing stored results' };

  return (
    <section className="fi-root fi-card" aria-labelledby="fi-title">
      <header className="fi-header">
        <div>
          <h3 id="fi-title" className="fi-title font-display">
            <Sparkles size={18} /> {title}
            {scopeLabel && <span className="fi-scope">{scopeLabel}</span>}
          </h3>
          <p className="fi-headline">{data.headline}</p>
        </div>
        <div className="fi-header-side">
          <span className={`fi-status ${status.cls}`}>{status.text}</span>
          <button type="button" className="fi-icon-btn" onClick={refresh} title="Refresh analysis"
            aria-label="Refresh analysis">
            <RefreshCw size={15} />
          </button>
        </div>
      </header>

      {data.analysed > 0 && <SentimentBar sentiment={data.sentiment} />}

      {languages.length > 0 && (
        <div className="fi-languages">
          <Languages size={14} />
          {languages.map(([lang, n]) => (
            <span key={lang} className="fi-chip">{LANGUAGE_NAMES[lang] || lang} · {n}</span>
          ))}
        </div>
      )}

      {data.summary && (
        <div className="fi-grid">
          <div className="fi-panel">
            <h4 className="fi-panel-title positive"><ThumbsUp size={15} /> What students liked</h4>
            <SummaryList items={data.summary.liked} empty="No clearly positive comments yet." />
          </div>
          <div className="fi-panel">
            <h4 className="fi-panel-title negative"><TriangleAlert size={15} /> What to improve</h4>
            <SummaryList items={data.summary.improve} empty="No complaints or suggestions yet." />
          </div>
        </div>
      )}

      {(data.topIssues?.length > 0 || data.strengths?.length > 0) && (
        <div className="fi-grid">
          <div className="fi-panel">
            <h4 className="fi-panel-title negative">Top issues</h4>
            <ThemeList items={data.topIssues} kind="negative" onRespond={onRespond} />
          </div>
          <div className="fi-panel">
            <h4 className="fi-panel-title positive">Strengths</h4>
            <ThemeList items={data.strengths} kind="positive" />
          </div>
        </div>
      )}

      {data.keywords?.length > 0 && (
        <div className="fi-keywords">
          <span className="fi-label">Frequent terms</span>
          {data.keywords.map(k => (
            <span key={k.term} className={`fi-keyword ${k.sentiment}`} title={`${k.count} comment(s)`}>{k.term}</span>
          ))}
        </div>
      )}

      <div className="fi-quality">
        <div><strong>{data.analysed}</strong><span>comments analysed</span></div>
        <div><strong>{q.flagged || 0}</strong><span>with offensive words hidden</span></div>
        <div><strong>{q.straightLined || 0}</strong><span>gave the same rating to every question</span></div>
        <div><strong>{q.mismatch || 0}</strong><span>ratings and comment disagree</span></div>
        <div><strong>{q.piiRedacted || 0}</strong><span>personal details removed</span></div>
      </div>

      <p className="fi-footnote">
        Automatic analysis of English, Banglish and Bangla comments. It can misread sarcasm or unusual
        spelling, so read the comments themselves before acting on it.
      </p>
    </section>
  );
}
