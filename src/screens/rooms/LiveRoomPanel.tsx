import React, { useMemo } from 'react';
import { Platform, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { version as sourceVersion } from '../../../package.json';
import { QrCode } from '../../components/rooms/QrCode';
import { COLORS, SIZES, THEME } from '../../constants/theme';
import { HostSnapshot } from '../../rooms/hostRoom';
import { guestRoom } from '../../rooms/runtime';
import { GuestSnapshot } from '../../rooms/guestRoom';
import {
  buildReportText,
  formatClock,
  formatLink,
  formatMs,
  netOffset,
  ReportRow,
  verdictForClock,
  verdictForNet,
  Verdict,
} from '../../rooms/readout';

/**
 * The room, live.
 *
 * The host sees every device's measured numbers because every device reports
 * them. A guest sees only its own, because a guest never receives anyone
 * else's measurements: what it does not have, it does not show.
 */
export function LiveRoomPanel(props: {
  role: 'host' | 'guest';
  host?: HostSnapshot;
  guest?: GuestSnapshot;
  topInset: number;
  onClose: () => void;
  onLeave: () => void;
  onSyncTest?: () => void;
  onContinueLocally?: () => void;
}) {
  const isHost = props.role === 'host';
  const host = props.host;
  const guest = props.guest;

  const code = isHost ? host?.code ?? '' : guest?.code ?? '';
  const roomName = isHost ? host?.roomName ?? 'Room' : guest?.roomName ?? 'Room';

  const rows: ReportRow[] = useMemo(() => {
    if (!isHost || !host) return [];
    // The host is the reference, so it has no measurement of its own to show.
    const self: ReportRow = {
      name: 'This phone',
      role: 'host',
      clockMs: null,
      playMs: null,
      trimMs: null,
      netMs: null,
      stalls: null,
      link: 'wifi',
      phase: 'playing',
    };
    return [self, ...host.members.map((member) => {
      const reading = host.readings[member.id];
      return {
        name: member.name,
        role: member.role,
        clockMs: reading ? reading.clockUncertaintyMs : null,
        playMs: reading ? reading.measuredOffsetMs : null,
        trimMs: reading ? reading.trimMs : null,
        netMs: netOffset(reading ?? null),
        stalls: reading ? reading.stalls : null,
        link: reading?.link ?? member.link,
        phase: member.phase,
      };
    })];
  }, [host, isHost]);

  const myReading = guest?.reading ?? null;
  const myNet = netOffset(myReading);
  const myVerdict = verdictForNet(myNet);

  const shareInvite = () => {
    if (!host?.invite) return;
    void Share.share({
      message: `Join my Vibe2X room "${host.roomName}" (code ${host.code}). Tap to join: ${host.invite}`,
    }).catch(() => undefined);
  };

  const shareReport = () => {
    if (!host) return;
    void Share.share({
      message: buildReportText({
        code: host.code,
        roomName: host.roomName,
        hostName: host.hostName,
        trackTitle: host.track?.title ?? null,
        device: `${Platform.OS} ${Platform.Version}`,
        appVersion: sourceVersion,
        rows,
      }),
    }).catch(() => undefined);
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.container, { paddingTop: props.topInset + SIZES.md }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>{isHost ? 'HOSTING' : 'IN THE ROOM'}</Text>
          <Text style={styles.title}>{roomName}</Text>
          <Text style={styles.subtitle}>
            {isHost ? 'This phone is the room' : `${guest?.hostName ?? 'The host'} is hosting`}
          </Text>
        </View>
        <TouchableOpacity onPress={props.onClose} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Hide the room sheet">
          <Text style={styles.closeText}>Done</Text>
        </TouchableOpacity>
      </View>

      {!!code && (
        <View style={styles.codeCard}>
          {isHost && !!host?.invite && (
            <>
              <QrCode text={host.invite} size={224} />
              <Text style={styles.qrCaption}>Scan this, or type the code below</Text>
            </>
          )}
          <Text style={styles.codeLabel}>ROOM CODE</Text>
          <Text style={styles.code} accessibilityLabel={`Room code ${code}`}>{code}</Text>
          {isHost && !!host?.addresses.length && (
            <Text style={styles.address}>
              {host.addresses[0]}:{host.port}
            </Text>
          )}
          {isHost && (
            <TouchableOpacity style={styles.shareButton} onPress={shareInvite} accessibilityRole="button" accessibilityLabel="Share the invite">
              <Text style={styles.shareText}>Share invite</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {isHost && !!host?.error && (
        <View style={styles.alertCard}>
          <Text style={styles.alertText}>{host.error}</Text>
        </View>
      )}

      {isHost && host?.preparing && (
        <View style={styles.alertCard}>
          <Text style={styles.alertText}>Downloading this song for the room…</Text>
        </View>
      )}

      {!isHost && guest?.phase === 'reconnecting' && (
        <View style={styles.alertCard}>
          <Text style={styles.alertText}>Reconnecting to the host. The song keeps playing from this phone.</Text>
        </View>
      )}

      {!isHost && !!guest?.error && guest.phase !== 'ended' && (
        <View style={styles.alertCard}>
          <Text style={styles.alertText}>{guest.error}</Text>
          <TouchableOpacity
            style={styles.shareButton}
            onPress={() => { void guestRoom.retryAudio(); }}
            accessibilityRole="button"
            accessibilityLabel="Try loading the audio again"
          >
            <Text style={styles.shareText}>Try the audio again</Text>
          </TouchableOpacity>
        </View>
      )}

      {!isHost && guest?.phase === 'ended' && (
        <View style={styles.alertCard}>
          <Text style={styles.alertText}>{guest.error ?? 'The host stopped answering. The room ended.'}</Text>
          <TouchableOpacity style={styles.shareButton} onPress={props.onContinueLocally} accessibilityRole="button" accessibilityLabel="Continue on this phone">
            <Text style={styles.shareText}>Continue on this phone</Text>
          </TouchableOpacity>
        </View>
      )}

      {!!host?.track && (
        <View style={styles.trackCard}>
          <Text style={styles.trackLabel}>PLAYING IN THE ROOM</Text>
          <Text style={styles.trackTitle} numberOfLines={1}>{host.track.title}</Text>
          <Text style={styles.trackArtist} numberOfLines={1}>{host.track.artist}</Text>
        </View>
      )}

      {isHost ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>MEASURED ON EACH DEVICE</Text>
          {rows.length === 0 && <Text style={styles.empty}>No guests yet. Share the invite.</Text>}
          {rows.map((row) => (
            <View key={row.name + row.role} style={styles.row}>
              <View style={styles.rowTop}>
                <Dot verdict={row.role === 'host' ? 'unknown' : verdictForNet(row.netMs)} />
                <Text style={styles.rowName} numberOfLines={1}>{row.name}</Text>
                <Text style={styles.rowVerdict}>
                  {row.role === 'host' ? 'reference' : verdictLabel(verdictForNet(row.netMs))}
                </Text>
                <Text style={styles.rowNet}>
                  {row.role === 'host' ? '0 ms' : formatMs(row.netMs, { signed: true })}
                </Text>
              </View>
              <View style={styles.rowBottom}>
                <Text style={styles.rowMeta}>clock {formatClock(row.clockMs)}</Text>
                <Text style={styles.rowMeta}>play {formatMs(row.playMs, { signed: true })}</Text>
                <Text style={styles.rowMeta}>trim {formatMs(row.trimMs, { signed: true })}</Text>
                <Text style={styles.rowMeta}>stalls {row.stalls ?? '—'}</Text>
                <Text style={styles.rowMeta}>{formatLink(row.link)}</Text>
              </View>
              {!!host?.readings[host.members.find((member) => member.name === row.name)?.id ?? '']?.audioError && (
                <Text style={styles.rowError}>
                  audio: {host.readings[host.members.find((member) => member.name === row.name)?.id ?? '']?.audioError}
                </Text>
              )}
            </View>
          ))}
          {rows.length > 0 && (
            <Text style={styles.legend}>
              play is what this phone measured against the room. net is play minus its speaker trim.
            </Text>
          )}
          {!!host?.served && (
            <Text style={styles.legend}>
              {host.served.requests === 0
                ? 'No guest has asked this phone for audio yet.'
                : `Server: ${host.served.requests} requests, ${(host.served.bytes / (1024 * 1024)).toFixed(1)} MB served${host.served.notFound ? `, ${host.served.notFound} not found` : ''}.`}
            </Text>
          )}
          <TouchableOpacity style={styles.shareButton} onPress={shareReport} accessibilityRole="button" accessibilityLabel="Share the sync report">
            <Text style={styles.shareText}>Share report</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>THIS PHONE</Text>
          <View style={styles.bigRow}>
            <Text style={styles.bigNumber}>{formatMs(myNet, { signed: true })}</Text>
            <View style={styles.bigSide}>
              <Dot verdict={myVerdict} />
              <Text style={styles.bigVerdict}>{verdictLabel(myVerdict)}</Text>
            </View>
          </View>
          <Text style={styles.bigCaption}>measured against the room, after this phone's speaker trim</Text>
          <Text style={styles.transport}>
            {guest?.track?.id === 'click'
              ? 'Sync test tone, played on this phone'
              : `Streaming from ${guest?.hostAddress || 'the host'} over ${formatLink(myReading?.link ?? 'unknown')}`}
          </Text>

          <View style={styles.metrics}>
            <Metric label="clock" value={formatClock(myReading?.clockUncertaintyMs ?? null)} />
            <Metric label="play" value={formatMs(myReading?.measuredOffsetMs ?? null, { signed: true })} />
            <Metric label="trim" value={formatMs(myReading?.trimMs ?? null, { signed: true })} />
            <Metric label="stalls" value={String(myReading?.stalls ?? 0)} />
            <Metric label="link" value={formatLink(myReading?.link ?? 'unknown')} />
            <Metric
              label="state"
              value={myReading?.buffering ? 'buffering' : myReading?.playing ? 'playing' : 'paused'}
            />
          </View>

          <Text style={styles.trimLabel}>
            Speaker trim: if your speaker is late, play this phone that many ms earlier.
          </Text>
          <View style={styles.trimRow}>
            {[-100, -20, -5, 5, 20, 100].map((step) => (
              <TouchableOpacity
                key={step}
                style={styles.trimButton}
                onPress={() => guest && guestRoomSetTrim(guest, step)}
                accessibilityRole="button"
                accessibilityLabel={`Trim ${step > 0 ? 'ahead' : 'behind'} by ${Math.abs(step)} milliseconds`}
              >
                <Text style={styles.trimButtonText}>{step > 0 ? `+${step}` : step}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {isHost && (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>GUESTS</Text>
          {(host?.members.length ?? 0) === 0 && <Text style={styles.empty}>Nobody has joined yet.</Text>}
          {host?.members.map((member) => (
            <View key={member.id} style={styles.memberRow}>
              <Dot verdict={member.phase === 'stalled' ? 'bad' : member.phase === 'playing' ? 'good' : 'unknown'} />
              <Text style={styles.memberName} numberOfLines={1}>{member.name}</Text>
              <Text style={styles.memberPhase}>{member.phase}</Text>
            </View>
          ))}
        </View>
      )}

      {!isHost && (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>IN THE ROOM</Text>
          {guest?.members.map((member) => (
            <View key={member.id} style={styles.memberRow}>
              <Dot verdict={member.phase === 'stalled' ? 'bad' : member.phase === 'playing' ? 'good' : 'unknown'} />
              <Text style={styles.memberName} numberOfLines={1}>{member.name}</Text>
              <Text style={styles.memberPhase}>{member.role === 'host' ? 'host' : member.phase}</Text>
            </View>
          ))}
          <Text style={styles.legend}>The host sees every device's numbers. This phone shows its own.</Text>
        </View>
      )}

      {isHost && props.onSyncTest && (
        <TouchableOpacity style={styles.secondary} onPress={props.onSyncTest} accessibilityRole="button" accessibilityLabel="Play the sync test click">
          <Text style={styles.secondaryText}>Play sync test click</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity style={styles.danger} onPress={props.onLeave} accessibilityRole="button" accessibilityLabel="Leave the room">
        <Text style={styles.dangerText}>{isHost ? 'End the room' : 'Leave the room'}</Text>
      </TouchableOpacity>

      <Text style={styles.footer}>
        {isHost
          ? 'Keep this app open, or playing: the room server lives in this process.'
          : 'If the host leaves, this song finishes from this phone and the room ends.'}
      </Text>
    </ScrollView>
  );
}

/** The trim buttons talk to the room singleton, never to a screen-level copy. */
function guestRoomSetTrim(snapshot: GuestSnapshot, delta: number): void {
  const current = snapshot.reading?.trimMs ?? 0;
  const next = Math.max(-2000, Math.min(2000, current + delta));
  guestRoom.setTrim(next);
}

function Metric(props: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{props.label}</Text>
      <Text style={styles.metricValue}>{props.value}</Text>
    </View>
  );
}

function Dot(props: { verdict: Verdict }) {
  return (
    <View
      style={[
        styles.dot,
        props.verdict === 'good' && styles.dotGood,
        props.verdict === 'warn' && styles.dotWarn,
        props.verdict === 'bad' && styles.dotBad,
      ]}
    />
  );
}

function verdictLabel(verdict: Verdict): string {
  if (verdict === 'good') return 'in sync';
  if (verdict === 'warn') return 'close';
  if (verdict === 'bad') return 'off';
  return 'no reading';
}

const styles = StyleSheet.create({
  container: { padding: SIZES.lg, paddingBottom: SIZES.xxxl, gap: SIZES.md },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SIZES.md },
  eyebrow: { fontSize: 11, letterSpacing: 1.6, fontWeight: '700', color: COLORS.text.secondary },
  title: { fontSize: 26, fontWeight: '700', color: COLORS.text.primary, marginTop: 2 },
  subtitle: { fontSize: 13, color: COLORS.text.secondary, marginTop: 2 },
  closeButton: { minHeight: 48, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' },
  closeText: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary },

  codeCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.glassBorder,
    padding: SIZES.md,
    alignItems: 'center',
    gap: SIZES.xs,
  },
  codeLabel: { fontSize: 10, letterSpacing: 1.6, fontWeight: '700', color: COLORS.text.secondary },
  code: { fontSize: 44, fontWeight: '700', letterSpacing: 10, color: COLORS.text.primary },
  qrCaption: { fontSize: 12, color: COLORS.text.secondary, marginTop: SIZES.xs },
  address: { fontSize: 13, color: COLORS.text.secondary },
  shareButton: {
    marginTop: SIZES.sm,
    minHeight: 44,
    paddingHorizontal: SIZES.lg,
    borderRadius: 14,
    backgroundColor: THEME.accent.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareText: { color: THEME.text.inverse, fontWeight: '700', fontSize: 14 },

  alertCard: {
    backgroundColor: COLORS.surfaceRaised,
    borderRadius: 16,
    padding: SIZES.md,
    gap: SIZES.sm,
  },
  alertText: { fontSize: 13, lineHeight: 19, color: COLORS.text.primary },

  trackCard: { paddingHorizontal: SIZES.xs, gap: 2 },
  trackLabel: { fontSize: 10, letterSpacing: 1.4, fontWeight: '700', color: COLORS.text.secondary },
  trackTitle: { fontSize: 17, fontWeight: '600', color: COLORS.text.primary },
  trackArtist: { fontSize: 13, color: COLORS.text.secondary },

  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.glassBorder,
    padding: SIZES.md,
    gap: SIZES.sm,
  },
  cardLabel: { fontSize: 10, letterSpacing: 1.4, fontWeight: '700', color: COLORS.text.secondary },
  empty: { fontSize: 13, color: COLORS.text.secondary },
  legend: { fontSize: 11, lineHeight: 16, color: COLORS.text.muted },
  transport: { fontSize: 12, color: COLORS.text.secondary, marginTop: SIZES.xs },
  rowError: { fontSize: 11, lineHeight: 16, color: COLORS.text.primary, paddingLeft: 18 },

  row: { paddingVertical: SIZES.sm, gap: 4 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm },
  rowName: { flex: 1, fontSize: 15, fontWeight: '600', color: COLORS.text.primary },
  rowVerdict: { fontSize: 11, color: COLORS.text.secondary },
  rowNet: { fontSize: 15, fontWeight: '700', color: COLORS.text.primary, minWidth: 62, textAlign: 'right' },
  rowBottom: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm, paddingLeft: 18 },
  rowMeta: { fontSize: 11, color: COLORS.text.secondary },

  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.text.muted },
  dotGood: { backgroundColor: THEME.accent.action },
  dotWarn: { backgroundColor: COLORS.text.secondary },
  dotBad: { backgroundColor: COLORS.text.primary },

  bigRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bigNumber: { fontSize: 40, fontWeight: '700', color: COLORS.text.primary },
  bigSide: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bigVerdict: { fontSize: 13, color: COLORS.text.secondary },
  bigCaption: { fontSize: 11, color: COLORS.text.muted, marginTop: -4 },

  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.md, marginTop: SIZES.sm },
  metric: { minWidth: 84 },
  metricLabel: { fontSize: 10, letterSpacing: 1, color: COLORS.text.secondary, textTransform: 'uppercase' },
  metricValue: { fontSize: 15, fontWeight: '600', color: COLORS.text.primary },

  trimLabel: { fontSize: 11, lineHeight: 16, color: COLORS.text.secondary, marginTop: SIZES.sm },
  trimRow: { flexDirection: 'row', gap: SIZES.sm, flexWrap: 'wrap' },
  trimButton: {
    minHeight: 44,
    minWidth: 52,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trimButtonText: { color: COLORS.text.primary, fontWeight: '600', fontSize: 14 },

  memberRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingVertical: 6 },
  memberName: { flex: 1, fontSize: 14, color: COLORS.text.primary },
  memberPhase: { fontSize: 11, color: COLORS.text.secondary },

  secondary: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: COLORS.text.primary, fontSize: 15, fontWeight: '600' },
  danger: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  dangerText: { color: COLORS.text.secondary, fontSize: 14, fontWeight: '600' },
  footer: { fontSize: 11, lineHeight: 16, color: COLORS.text.muted },
});
