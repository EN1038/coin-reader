import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { isProvisionalSessionUser } from '../lib/authSession';
import {
  isProfileCompletionExemptPath,
  needsProfileCompletion,
  profileCompletionHref,
} from '../lib/profileCompletion';

/**
 * After Google / LINE (or any login) without birth_date, keep the reader on
 * /auth/complete. Browser Back alone must not unlock the rest of the app.
 */
export function ProfileCompletionGate({ children }: { children: ReactNode }) {
  const { user, loading } = useApp();
  const { pathname, search } = useLocation();

  if (loading || !user || isProvisionalSessionUser(user)) return children;
  if (!needsProfileCompletion(user)) return children;
  if (isProfileCompletionExemptPath(pathname)) return children;

  const next = `${pathname}${search}`;
  return <Navigate to={profileCompletionHref(next)} replace />;
}
