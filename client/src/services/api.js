import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.PROD ? '/api' : (import.meta.env.VITE_API_URL || '/api'),
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('ruet_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Send the user back to the login page of the role they were signed in as.
      const loginPath = localStorage.getItem('ruet_student')
        ? '/student/login'
        : localStorage.getItem('ruet_teacher')
          ? '/teacher/login'
          : '/login';
      localStorage.removeItem('ruet_token');
      localStorage.removeItem('ruet_admin');
      localStorage.removeItem('ruet_student');
      localStorage.removeItem('ruet_teacher');
      const path = window.location.pathname;
      if (
        path !== '/login' &&
        path !== '/student/login' &&
        path !== '/student/register' &&
        path !== '/teacher/login' &&
        path !== '/teacher/register' &&
        path !== '/forgot-password'
      ) {
        window.location.href = loginPath;
      }
    }
    return Promise.reject(error);
  }
);

export default api;
