import { headers } from 'next/headers';
import { NextRequest } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import { GET as sessionRequest } from '../../../api/v1/[...path]/route';
import { guideForPath, guidesVisibleTo } from '../guides';
import Help from '../viewer';

// The authenticated session lookup must happen per request, never during build-time prerendering.
export const dynamic = 'force-dynamic';

export default async function HelpPage({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const incoming = await headers();
  const requestHeaders = new Headers();
  for (const key of ['cookie', 'referer', 'origin']) {
    const value = incoming.get(key);
    if (value) requestHeaders.set(key, value);
  }
  // The existing proxy resolves the backend from server configuration.
  const response = await sessionRequest(
    new NextRequest('https://localhost/api/v1/auth/me', {
      headers: requestHeaders,
    }),
  );
  if (response.status === 401) redirect('/login');
  if (!response.ok) notFound();
  const role = (await response.json()).data?.user?.role;
  if (role !== 'ADMIN' && role !== 'SUPERVISOR' && role !== 'CASHIER')
    notFound();
  const allowed = guidesVisibleTo(role);
  const { path = [] } = await params;
  const article = guideForPath(role, path);
  if (path.length && !article) notFound();
  return <Help items={allowed} article={article} />;
}
