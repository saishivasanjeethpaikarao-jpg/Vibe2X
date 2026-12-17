import React, { useMemo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { THEME } from '../../constants/theme';
import { trackMarkPath } from './trackMark';

export type VibeGlyphProps = { color?: string; size?: number; strokeWidth?: number };
type Name = 'vibe' | 'mood' | 'queue' | 'local' | 'track';
const shapes: Record<Exclude<Name, 'track'>, string> = {
  vibe: 'M12 3 20.5 8.2 20.5 15.8 12 21 3.5 15.8 3.5 8.2Z M6.8 12h2.5l2-3.3 2.1 6.6 1.8-3.3h2',
  mood: 'M3 16.75c2.4 0 3.25-3 6-3s3.25 3 6 3 3.5-3 6-3 M3 20c2.4 0 3.25-3 6-3s3.25 3 6 3 3.5-3 6-3 M7.8 10.5a4.2 4.2 0 0 1 8.4 0',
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
export const QueueIcon = (props: VibeGlyphProps) => <VibeGlyph name="queue" {...props} />;
export const LocalFilesIcon = (props: VibeGlyphProps) => <VibeGlyph name="local" {...props} />;
