import React, { useMemo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { THEME } from '../../constants/theme';
import { trackMarkPath } from './trackMark';

export type VibeGlyphProps = { color?: string; size?: number; strokeWidth?: number };
type Name = 'vibe' | 'mood' | 'chill' | 'focus' | 'energy' | 'queue' | 'local' | 'track';
const shapes: Record<Exclude<Name, 'track'>, string> = {
  vibe: 'M12 3 20.5 8.2 20.5 15.8 12 21 3.5 15.8 3.5 8.2Z M6.8 12h2.5l2-3.3 2.1 6.6 1.8-3.3h2',
  mood: 'M3 16.75c2.4 0 3.25-3 6-3s3.25 3 6 3 3.5-3 6-3 M3 20c2.4 0 3.25-3 6-3s3.25 3 6 3 3.5-3 6-3 M7.8 10.5a4.2 4.2 0 0 1 8.4 0',
  chill: 'M3 17.8h18 M6 14.6c2.7 0 4.75-1.45 6.7-1.45 2.35 0 3.1 1.45 5.3 1.45 M14.2 5.2a4.9 4.9 0 0 0-5.7 5.4A6.1 6.1 0 0 1 14.2 5.2Z',
  focus: 'M8.4 4.4h-4v4 M15.6 4.4h4v4 M4.4 15.6v4h4 M15.6 19.6h4v-4 M12 8.2l3.8 3.8-3.8 3.8L8.2 12Z',
  energy: 'M12.4 3.5 6.5 12h4.3L9.5 20.5l8-10.3H13l1.1-6.7 M3.5 8.3h2.7 M18.2 16h2.3',
  queue: 'M3.5 5h14 M3.5 10h11 M3.5 15h7 M18 10.5h2.5v10h-4.9 M13 18.1l2.6 2.4-2.6 2.3',
  local: 'M4 7h5l2 2.5h9.5v10H4Z M4 7V4.5h10l2.5 2.5H20 M11.75 15.5v-4l3 1.4',
};

export function VibeGlyph({ name, seed = 'vibe2x', color = THEME.text.primary, size = 24, strokeWidth = 1.7 }: VibeGlyphProps & { name: Name; seed?: string }) {
  const mark = useMemo(() => (name === 'track' ? trackMarkPath(seed) : shapes[name]), [name, seed]);
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false} focusable={false}>
    <Path d={mark} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    {name === 'local' && <Circle cx={10.25} cy={15.75} r={1.65} fill={color} />}
  </Svg>;
}

export const VibeIcon = (props: VibeGlyphProps) => <VibeGlyph name="vibe" {...props} />;
export const MoodIcon = (props: VibeGlyphProps) => <VibeGlyph name="mood" {...props} />;
export const ChillIcon = (props: VibeGlyphProps) => <VibeGlyph name="chill" {...props} />;
export const FocusIcon = (props: VibeGlyphProps) => <VibeGlyph name="focus" {...props} />;
export const EnergyIcon = (props: VibeGlyphProps) => <VibeGlyph name="energy" {...props} />;
export const QueueIcon = (props: VibeGlyphProps) => <VibeGlyph name="queue" {...props} />;
export const LocalFilesIcon = (props: VibeGlyphProps) => <VibeGlyph name="local" {...props} />;
