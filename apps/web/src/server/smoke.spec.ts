import { NextResponse } from 'next/server';

test('NextResponse works in the Jest environment', async () => {
  const res = NextResponse.json({ ok: true }, { status: 201 });
  res.cookies.set('a', 'b', { path: '/', httpOnly: true });
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers.getSetCookie().length).toBe(1);
});
