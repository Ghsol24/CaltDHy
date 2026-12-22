import React, { useEffect } from 'react';
import { Link } from 'react-router';
import { useAuthStore } from '../stores/useAuthStore';
import { useTranslation } from '../i18n/useTranslation';
import { PublicPageShell } from '../components/layout/PublicPageShell';
import {
  EYES, HEAD_FILLED, JERRY_CREAM, JERRY_GOLD, JERRY_INK, NOSE, SURPRISED_BROWS,
} from '../components/ui/jerry/jerryArt';
import { getNotFoundCopy } from './notFoundCopy';
import './auth.css';
import './not-found.css';

/** Cùng khung toạ độ với logo: Jerry nhìn đồng xu vừa nảy khỏi ví rồi lăn đi mất. */
function LostCoinScene() {
  return (
    <svg className="not-found__scene" viewBox="60 60 840 390" fill="none" aria-hidden="true" focusable="false">
      <path className="not-found__ground" d="M66 436H894" />
      <path className="not-found__trail" d="M420 300Q486 236 540 428Q596 318 648 428Q694 366 738 428" />
      <g stroke={JERRY_INK} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
        <path d="M104 226V214Q104 192 128 192H350Q373 192 373 215V244H104Z" fill="#0B3D2E" />
        <path d={HEAD_FILLED} fill={JERRY_CREAM} />
        <path d={SURPRISED_BROWS} strokeWidth="7" />
        <path d="M104 214C104 229 114 238 130 238H365Q390.5 238 390.5 263V398Q390.5 436 352.5 436H142Q104 436 104 398Z" fill="#54B48C" />
        <path d="M337 302H396Q408 302 408 314V362Q408 374 396 374H337A36 36 0 0 1 337 302Z" fill="#398F6C" />
        <circle cx="337" cy="338" r="17" fill="#0B3D2E" strokeWidth="7" />
        <circle cx="800" cy="400" r="31" fill={JERRY_GOLD} />
      </g>
      <circle cx="800" cy="400" r="18" stroke="#FCE394" strokeWidth="5" />
      {EYES.map((x) => (
        <g key={x}>
          <circle cx={x} cy="190" r="13" fill={JERRY_INK} />
          <circle cx={x + 5} cy="188" r="4.4" fill="#FFFFFF" />
        </g>
      ))}
      <path d={NOSE} fill={JERRY_INK} />
    </svg>
  );
}

export function NotFoundPage() {
  const { lang } = useTranslation();
  const copy = getNotFoundCopy(lang);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  // PublicTopbar chỉ đặt tiêu đề tab cho các địa chỉ nó biết.
  useEffect(() => { document.title = copy.tab; }, [copy]);

  return (
    <PublicPageShell className="not-found">
      <LostCoinScene />
      <h1 className="not-found__title">{copy.title}</h1>
      <Link to={isAuthenticated ? '/spending/home' : '/'} replace className="btn btn--primary btn--lg not-found__action">
        {isAuthenticated ? copy.home : copy.intro}
      </Link>
    </PublicPageShell>
  );
}
