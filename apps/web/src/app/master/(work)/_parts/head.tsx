import m from '../../master.module.css';

/** A page's heading in the Master Workplace. */
export function Head({ eyebrow, title, lead, children }: { eyebrow?: string; title: string; lead?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className={m.head}>
      <div>
        {eyebrow && <p className={m.eyebrow}>{eyebrow}</p>}
        <h1 className={m.title}>{title}</h1>
        {lead && <p className={m.lead}>{lead}</p>}
      </div>
      {children && <div className={m.actions}>{children}</div>}
    </div>
  );
}

/** Pills that filter a list; the current one is dark. */
export function Pills({ items }: { items: { href: string; label: string; on: boolean; count?: number }[] }) {
  return (
    <div className={m.filters}>
      {items.map((i) => (
        <a key={i.href} href={i.href} className={m.pill} aria-current={i.on ? 'true' : undefined}>
          {i.label}{i.count != null && <b>{i.count.toLocaleString('en-NG')}</b>}
        </a>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className={m.empty}><b>{title}</b>{children && <p>{children}</p>}</div>;
}
