import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { COLORS, SIZES, THEME } from '../../constants/theme';
import { parseInvite, RoomInvite } from '../../rooms/invite';

/**
 * Reading a room's QR.
 *
 * The camera is asked for here and nowhere else, and never at launch. The
 * sentence explaining why is on screen before the system prompt, because being
 * asked for a camera in a music app deserves a reason at that moment.
 *
 * Declining costs nothing: the code and the address are still on the screen
 * behind this sheet, and this panel says so instead of dead-ending.
 */
type Stage = 'explain' | 'scanning' | 'denied';

export function ScanQrSheet(props: {
  visible: boolean;
  onClose: () => void;
  onScanned: (invite: RoomInvite) => void;
  onUseCode: () => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [stage, setStage] = useState<Stage>('explain');
  const [notice, setNotice] = useState<string | null>(null);
  const handled = useRef(false);
  const lastRejectedAt = useRef(0);

  const reset = useCallback(() => {
    handled.current = false;
    lastRejectedAt.current = 0;
    setNotice(null);
    setStage('explain');
  }, []);

  // Every time the sheet opens, it opens on the explanation, never mid-camera.
  useEffect(() => {
    if (props.visible) reset();
  }, [props.visible, reset]);

  const close = useCallback(() => {
    reset();
    props.onClose();
  }, [props, reset]);

  const useCode = useCallback(() => {
    reset();
    props.onUseCode();
  }, [props, reset]);

  const beginScan = useCallback(async () => {
    if (permission?.granted) {
      setStage('scanning');
      return;
    }
    const result = await requestPermission();
    setStage(result.granted ? 'scanning' : 'denied');
  }, [permission?.granted, requestPermission]);

  const onScanned = useCallback(
    ({ data }: { data: string }) => {
      if (handled.current) return;
      const invite = parseInvite(data);
      if (!invite) {
        // A QR that is not a room, or a room from another app.
        const now = Date.now();
        if (now - lastRejectedAt.current > 1500) {
          lastRejectedAt.current = now;
          setNotice('That QR is not a Vibe2X room.');
        }
        return;
      }
      handled.current = true;
      reset();
      props.onScanned(invite);
    },
    [props, reset]
  );

  return (
    <Modal visible={props.visible} animationType="fade" transparent onRequestClose={close} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {stage === 'scanning' ? (
            <>
              <View style={styles.viewfinder}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={onScanned}
                />
                <View pointerEvents="none" style={styles.frame} />
              </View>
              <Text style={styles.title}>Point at the room's QR</Text>
              {!!notice && <Text style={styles.notice}>{notice}</Text>}
              <TouchableOpacity style={styles.secondary} onPress={useCode} accessibilityRole="button" accessibilityLabel="Type the code instead">
                <Text style={styles.secondaryText}>Type the code instead</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghost} onPress={close} accessibilityRole="button" accessibilityLabel="Close the scanner">
                <Text style={styles.ghostText}>Cancel</Text>
              </TouchableOpacity>
            </>
          ) : stage === 'denied' ? (
            <>
              <Text style={styles.title}>The camera is off</Text>
              <Text style={styles.body}>
                That is fine. Type the four-character code from the host's screen, or open the invite they sent
                you. Nothing else in the room needs the camera.
              </Text>
              <TouchableOpacity style={styles.primary} onPress={useCode} accessibilityRole="button" accessibilityLabel="Type the code instead">
                <Text style={styles.primaryText}>Type the code</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondary} onPress={beginScan} accessibilityRole="button" accessibilityLabel="Ask for the camera again">
                <Text style={styles.secondaryText}>Try the camera again</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghost} onPress={close} accessibilityRole="button" accessibilityLabel="Close">
                <Text style={styles.ghostText}>Close</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.title}>Scan the room's QR</Text>
              <Text style={styles.body}>
                Vibe2X uses the camera only to read a room's QR code. Nothing is recorded, and nothing is sent
                anywhere.
              </Text>
              <TouchableOpacity style={styles.primary} onPress={beginScan} accessibilityRole="button" accessibilityLabel="Continue and open the camera">
                <Text style={styles.primaryText}>Continue</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondary} onPress={useCode} accessibilityRole="button" accessibilityLabel="Type the code instead">
                <Text style={styles.secondaryText}>Type the code instead</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghost} onPress={close} accessibilityRole="button" accessibilityLabel="Not now">
                <Text style={styles.ghostText}>Not now</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    padding: SIZES.lg,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.glassBorder,
    padding: SIZES.lg,
    gap: SIZES.sm,
  },
  viewfinder: {
    height: 260,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#000000',
    marginBottom: SIZES.sm,
  },
  frame: {
    position: 'absolute',
    top: 30,
    left: 30,
    right: 30,
    bottom: 30,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.75)',
    borderRadius: 14,
  },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.text.primary },
  body: { fontSize: 14, lineHeight: 21, color: COLORS.text.secondary },
  notice: { fontSize: 12, color: COLORS.text.secondary },
  primary: {
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: THEME.accent.action,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SIZES.sm,
  },
  primaryText: { color: THEME.text.inverse, fontSize: 16, fontWeight: '700' },
  secondary: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: COLORS.text.primary, fontSize: 15, fontWeight: '600' },
  ghost: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  ghostText: { color: COLORS.text.secondary, fontSize: 14 },
});
