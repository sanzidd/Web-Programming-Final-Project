import { Link } from 'react-router-dom';
import { Home, SearchX } from 'lucide-react';

// Shown for any URL that does not match a route (instead of an empty page).
export default function NotFound() {
  return (
    <div className="container" style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: '16px', padding: '48px 16px' }}>
      <SearchX size={56} style={{ color: 'var(--text-secondary)' }} />
      <h1 className="font-display" style={{ fontSize: '2rem', color: 'var(--text-primary)', margin: 0 }}>Page not found</h1>
      <p style={{ color: 'var(--text-secondary)', maxWidth: 420, margin: 0 }}>
        The page you are looking for does not exist or may have been moved.
      </p>
      <Link to="/" className="btn btn-primary">
        <Home size={18} />
        Back to Home
      </Link>
    </div>
  );
}
