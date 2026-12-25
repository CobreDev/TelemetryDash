// Unsaved work on a screen: closing or reloading the page asks first, and so do the controls in
// the page that would take that screen away (they check `mayLeave`).
import { useEffect } from 'react';

let question: string | undefined;

export function useLeaveWarning(text: string | false) {
  useEffect(() => {
    if (!text) return;
    question = text;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', ask);
    return () => {
      question = undefined;
      removeEventListener('beforeunload', ask);
    };
  }, [text]);
}

export const mayLeave = () => !question || confirm(question);
