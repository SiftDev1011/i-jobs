'use client';

import { startTransition, type FormEvent } from 'react';

/**
 * Submits a form through a useActionState action without React clearing it afterwards (it resets
 * forms given `action={…}`), so a form the server refuses keeps everything the person typed.
 * Use as `<form onSubmit={keepTyped(act)}>`. Redirects from the action still work.
 */
export const keepTyped = (dispatch: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
  startTransition(() => dispatch(f));
};
