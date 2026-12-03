import { initialsOf } from '@/lib/brand';
import s from '../space.module.css';

/** A community's logo, or its initials on its colour. */
export function Mark({ name, url, size, className = '', style }: { name: string; url?: string | null; size: number; className?: string; style?: React.CSSProperties }) {
  return (
    <span className={`${s.mark} ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36), ...style }} aria-hidden="true">
      {url ? <img src={url} alt="" width={size} height={size} /> : initialsOf(name)}
    </span>
  );
}
