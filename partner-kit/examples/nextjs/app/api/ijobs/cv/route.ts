// POST { step: "link", file_name, content_type, size_bytes } → { upload_id, upload_url }
// POST { step: "parse", upload_id }                          → i-jobs reads the CV
import { NextResponse } from 'next/server';
import { getSignedInUser } from '@/lib/auth'; // ← your own auth
import { IjobsError } from '@/lib/ijobs-client';
import { ijobsMember } from '@/lib/ijobs';

export async function POST(req: Request) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ title: 'Sign in first' }, { status: 401 });
  const member = await ijobsMember(user.id);
  if (!member) return NextResponse.json({ title: 'Turn on job matching first' }, { status: 409 });
  const { me } = member;
  const body = await req.json();
  try {
    if (body.step === 'link') {
      // The page says "By uploading you agree to i-jobs' terms and privacy notice and to it reading your CV":
      // record that, or i-jobs won't read the CV.
      await Promise.all((['terms', 'privacy', 'matching'] as const).map((p) => me.recordConsent(p, true)));
      const link = await me.cvUploadLink({ file_name: String(body.file_name), content_type: body.content_type, size_bytes: Number(body.size_bytes) });
      return NextResponse.json({ upload_id: link.upload_id, upload_url: link.upload_url });
    }
    if (body.step === 'parse') return NextResponse.json(await me.parseCv(String(body.upload_id)), { status: 202 });
    return NextResponse.json({ title: 'Unknown step' }, { status: 400 });
  } catch (e) {
    if (e instanceof IjobsError) return NextResponse.json({ code: e.code, title: e.title }, { status: e.status || 502 });
    throw e;
  }
}
