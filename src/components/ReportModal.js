import React, { useEffect } from 'react';
import { ActivityIndicator, BackHandler, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';

export default function ReportModal({
  visible,
  reportingType,
  reportReason,
  onChangeReason,
  submittingReport,
  onSubmit,
  onClose,
  keyboardHeight,
}) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!submittingReport) onClose?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, submittingReport, onClose]);
  return (
    <Modal animationType="slide" transparent={true} visible={visible} onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingBottom: keyboardHeight }]}>
        <View style={[styles.content, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Report Content</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close report dialog" style={styles.closeBtn} onPress={onClose} disabled={submittingReport}>
              <Text style={styles.closeIcon}>✕</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.helperText}>
            Help us keep the community safe. Please explain why you are reporting this {reportingType}:
          </Text>
          <TextInput
            style={styles.input}
            accessibilityLabel="Report reason"
            placeholder="e.g. Offensive language, harassment, spam, etc."
            placeholderTextColor={colors.textMuted}
            value={reportReason}
            onChangeText={onChangeReason}
            multiline={true}
            numberOfLines={4}
            maxLength={500}
            editable={!submittingReport}
          />
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.submitBtn, submittingReport && { opacity: 0.7 }]}
            onPress={onSubmit}
            disabled={submittingReport}
          >
            {submittingReport ? (
              <ActivityIndicator size="small" color={colors.white}/>
            ) : (
              <Text style={styles.submitText}>Submit Report</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  content: { backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: 'bold', color: colors.textDark },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  closeIcon: { fontSize: 20, color: colors.textMuted },
  helperText: { fontSize: 14, color: colors.textMuted, marginBottom: 16, lineHeight: 20 },
  input: { borderWidth: 1, borderColor: '#EEEEEE', borderRadius: 12, padding: 12, fontSize: 14, color: colors.textDark, backgroundColor: '#FAFAFA', textAlignVertical: 'top', height: 100, marginBottom: 20 },
  submitBtn: { backgroundColor: colors.coral, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  submitText: { color: colors.white, fontSize: 16, fontWeight: 'bold' },
});
