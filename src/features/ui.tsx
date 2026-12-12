import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema.ts';
import { mainStatus } from '../lib/filter.ts';
import { closeOverlay, useBlobUrl } from '../lib/hooks.ts';
import { STATUS } from '../lib/labels.ts';
import type { ArtItem } from '../lib/types.ts';

const PATHS = {
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
  list: 'M4 6h16M4 12h16M4 18h16',
  route: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-12a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  chart: 'M5 20V10m7 10V4m7 16v-7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  filter: 'M4 6h16M7 12h10M10 18h4',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3M2 12h3m14 0h3',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'm5 13 4 4L19 7',
  star: 'm12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4l-5.5 2.9 1-6.2L3 9.7l6.2-.9L12 3Z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4V8Zm8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  down: 'm6 9 6 6 6-6',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Blatt, das von unten über die Ansicht geschoben wird */
export function SheetFrame({
  title,
  children,
  footer,
  onClose = closeOverlay,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <section className="sheet" role="dialog" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <Icon name="close" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </section>
    </>
  );
}

export function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

export function StatusDot({ item }: { item: ArtItem }) {
  const s = mainStatus(item);
  return (
    <span className={`status ${s}`}>
      <i aria-hidden />
      {STATUS[s]}
    </span>
  );
}

/** Eigenes Foto geht vor, danach das Bild aus der Quelle */
export function Thumb({ item }: { item: ArtItem }) {
  const photo = useLiveQuery(
    () => db.photos.where('artworkId').equals(item.id).first(),
    [item.id],
  );
  const own = useBlobUrl(photo?.blob);
  const [broken, setBroken] = useState(false);
  const src = own ?? (broken ? undefined : item.images[0]?.thumb);
  if (!src) return <span className="thumb none" aria-hidden />;
  return own ? (
    <img className="thumb" src={own} alt="" />
  ) : (
    <img
      className="thumb"
      src={src}
      alt=""
      loading="lazy"
      crossOrigin="anonymous"
      onError={() => setBroken(true)}
    />
  );
}

export function BlobImage({ blob, alt, onClick }: { blob: Blob; alt: string; onClick?: () => void }) {
  const url = useBlobUrl(blob);
  return url ? <img src={url} alt={alt} onClick={onClick} /> : null;
}
