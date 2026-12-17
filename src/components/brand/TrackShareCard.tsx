import React, { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { Track } from '../../core/types';
import { SIZES, THEME, TYPE } from '../../constants/theme';
import { trackMarkPath } from './trackMark';

const SIGNATURE = { width: 360, height: 430, markX: 27, markY: 94, markScale: 5.6 };
const lines = (text: string, length: number) => {
  const chars = Array.from(text);
  if (chars.length <= length) return [text];
  const first = chars.slice(0, length).join('');
  const boundary = first.lastIndexOf(' ');
  const split = boundary >= length * 0.6 ? boundary : length;
  const remainder = chars.slice(split).join('').trim();
  const restChars = Array.from(remainder);
  return [chars.slice(0, split).join('').trim(), restChars.length > length ? `${restChars.slice(0, length - 1).join('')}…` : remainder];
};
const xml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] ?? char));

function artworkParts(track: Track) {
  const title = lines(track.title, 21);
  const maxChars = Math.max(...title.map((value) => Array.from(value).length), 1);
  return { mark: trackMarkPath(track.id), title, titleSize: Math.min(34, Math.floor(296 / (maxChars * 0.91))),
    artist: lines(track.artist.name, 28)[0] + (Array.from(track.artist.name).length > 28 ? '…' : '') };
}

function webSvg(track: Track) {
  const { mark, title, titleSize, artist } = artworkParts(track);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1290" viewBox="0 0 360 430"><defs><linearGradient id="mat" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#0E0A14"/><stop offset="100%" stop-color="#271738"/></linearGradient></defs><rect width="360" height="430" rx="25" fill="url(#mat)"/><rect x="16" y="16" width="328" height="398" rx="19" fill="none" stroke="#6D4D8B"/><text x="28" y="59" fill="#F8F7FA" font-family="sans-serif" font-size="17" font-weight="700" letter-spacing="3">VIBE2X</text><g transform="translate(27 94) scale(5.6)"><path d="${mark}" fill="none" stroke="#E3C3FF" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></g><path d="M28 248H332" stroke="#6D4D8B"/>${title.map((value, index) => `<text x="28" y="${289 + index * 34}" fill="#F8F7FA" font-family="sans-serif" font-size="${titleSize}" font-weight="700">${xml(value)}</text>`).join('')}<text x="28" y="360" fill="#C6ADDD" font-family="sans-serif" font-size="16">${xml(artist)}</text><text x="28" y="389" fill="#E3C3FF" font-family="sans-serif" font-size="10" letter-spacing="2">TRACK MARK</text></svg>`;
}

async function saveOnWeb(track: Track) {
  const documentUrl = URL.createObjectURL(new Blob([webSvg(track)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = documentUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1290;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No image context');
    context.drawImage(image, 0, 0);
    const link = document.createElement('a'); link.href = canvas.toDataURL('image/png');
    link.download = 'vibe2x-track-card.png'; document.body.appendChild(link); link.click(); link.remove();
  } finally { URL.revokeObjectURL(documentUrl); }
}

export function TrackShareCard({ track }: { track: Track }) {
  const svgRef = useRef<Svg>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const { mark, title, titleSize, artist } = artworkParts(track);
  const save = async () => {
    if (working) return;
    setWorking(true); setError(false);
    try {
      if (Platform.OS === 'web') { await saveOnWeb(track); return; }
      const svg = svgRef.current;
      if (!svg || !(await Sharing.isAvailableAsync()) || !FileSystem.cacheDirectory) throw new Error('Sharing unavailable');
      const base64 = await new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Image export timed out')), 5000);
        svg.toDataURL((data) => { clearTimeout(timeout); data ? resolve(data) : reject(new Error('No image data')); }, { width: 1080, height: 1290 });
      });
      const uri = `${FileSystem.cacheDirectory}vibe2x-track-card.png`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share track card' });
    } catch { setError(true); } finally { setWorking(false); }
  };
  return <View style={styles.content}>
    <View style={styles.card} accessible accessibilityLabel={`Track card for ${track.title} by ${track.artist.name}`}>
      <Svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${SIGNATURE.width} ${SIGNATURE.height}`}>
        <Defs><LinearGradient id="track-card-mat" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0%" stopColor="#0E0A14" /><Stop offset="100%" stopColor="#271738" /></LinearGradient></Defs>
        <Rect width={360} height={430} rx={25} fill="url(#track-card-mat)" />
        <Rect x={16} y={16} width={328} height={398} rx={19} fill="none" stroke="#6D4D8B" />
        <SvgText fontFamily="sans-serif" x={28} y={59} fill="#F8F7FA" fontSize={17} fontWeight="700" letterSpacing={3}>VIBE2X</SvgText>
        <G translateX={SIGNATURE.markX} translateY={SIGNATURE.markY} scale={SIGNATURE.markScale}><Path d={mark} fill="none" stroke="#E3C3FF" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" /></G>
        <Path d="M28 248H332" stroke="#6D4D8B" />
        {title.map((line, index) => <SvgText fontFamily="sans-serif" key={index} x={28} y={289 + index * 34} fill="#F8F7FA" fontSize={titleSize} fontWeight="700">{line}</SvgText>)}
        <SvgText fontFamily="sans-serif" x={28} y={360} fill="#C6ADDD" fontSize={16}>{artist}</SvgText>
        <SvgText fontFamily="sans-serif" x={28} y={389} fill="#E3C3FF" fontSize={10} letterSpacing={2}>TRACK MARK</SvgText>
      </Svg>
    </View>
    {error && <Text style={styles.error} accessibilityLiveRegion="polite">Couldn’t export this image. Try again.</Text>}
    <TouchableOpacity style={styles.button} accessibilityRole="button" disabled={working} accessibilityState={{ disabled: working, busy: working }} onPress={() => void save()}>
      <Text style={styles.buttonText}>{working ? 'Preparing image…' : Platform.OS === 'web' ? 'Save PNG' : 'Share PNG'}</Text>
    </TouchableOpacity>
  </View>;
}

const styles = StyleSheet.create({
  content: { gap: SIZES.sm, alignItems: 'center' }, card: { width: '100%', maxWidth: 244, aspectRatio: 360 / 430 },
  error: { ...TYPE.caption, color: THEME.text.secondary },
  button: { minHeight: 48, paddingHorizontal: SIZES.lg, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.text.primary },
  buttonText: { ...TYPE.caption, color: THEME.text.inverse },
});
