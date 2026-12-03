import { Box, Image as ImageIcon, Palette } from 'lucide-react';
import CardShell from './CardShell';

export interface StyleReferenceCardData {
  title: string;
  subtitle?: string;
  style: Record<string, any>;
  status?: 'generating' | 'ready' | 'confirmed';
}

export interface ItemReferenceCardData {
  title: string;
  subtitle?: string;
  items: Array<Record<string, any>>;
  status?: 'generating' | 'ready' | 'confirmed';
}

function ReferenceImage({ src, alt }: { src?: string; alt: string }) {
  if (!src) {
    return (
      <div style={{
        minHeight: 100,
        display: 'grid',
        placeItems: 'center',
        color: 'var(--color-text-tertiary)',
        background: 'var(--color-bg-tertiary)',
        borderRadius: 'var(--r-md)',
        fontSize: 'var(--text-xs)',
      }}>
        <ImageIcon size={20} />
      </div>
    );
  }
  return <img src={src} alt={alt} style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 'var(--r-md)'}} />;
}

export function StyleReferenceCard({ data }: { data: StyleReferenceCardData }) {
  const style = data.style || {};
  const palette = Array.isArray(style.color_palette) ? style.color_palette : [];
  const motifs = Array.isArray(style.motifs) ? style.motifs : [];
  return (
    <CardShell title={data.title} subtitle={data.subtitle} icon={<Palette size={16} />}>
      <ReferenceImage src={style.reference_image || style.imageUrl} alt={data.title} />
      <div style={{ marginTop: 'var(--spacing-3)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
        {style.description || style.visual_style || '暂无风格描述'}
      </div>
      {[['主色板', palette], ['核心母题', motifs]].map(([label, values]) => (
        <div key={String(label)} style={{ marginTop: 'var(--spacing-2)' }}>
          <div style={{ marginBottom: 'var(--spacing-1)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>{label}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-1)' }}>
            {(values as string[]).map((value) => (
              <span key={value} style={{
                padding: '2px var(--spacing-2)',
                borderRadius: 'var(--r-sm)',
                background: 'var(--color-border-subtle)',
                color: 'var(--color-text-secondary)',
                fontSize: 'var(--text-xs)',
              }}>
                {value}
              </span>
            ))}
          </div>
        </div>
      ))}
    </CardShell>
  );
}

export function ItemReferenceCard({ data }: { data: ItemReferenceCardData }) {
  const items = Array.isArray(data.items) ? data.items : [];
  return (
    <CardShell title={data.title} subtitle={data.subtitle} icon={<Box size={16} />}>
      <div style={{ display: 'grid', gap: 'var(--spacing-3)' }}>
        {items.map((item, index) => (
          <div key={String(item.id || index)} style={{
            display: 'grid',
            gridTemplateColumns: '96px 1fr',
            gap: 'var(--spacing-3)',
            padding: 'var(--spacing-2)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--r-md)',
            background: 'var(--color-bg-tertiary)',
          }}>
            <ReferenceImage src={item.imageUrl || item.reference_image} alt={item.name || `道具 ${index + 1}`} />
            <div>
              <div style={{ color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                {item.name || `道具 ${index + 1}`}
              </div>
              <div style={{ marginTop: 'var(--spacing-1)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
                {item.description || item.usage || '暂无描述'}
              </div>
            </div>
          </div>
        ))}
        {items.length === 0 && <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>暂无道具参考</div>}
      </div>
    </CardShell>
  );
}
