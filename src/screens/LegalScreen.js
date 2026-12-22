import React from 'react';
import { Linking, Text, View } from 'react-native';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';

const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'support@orangeelixirs.com'; // Replace with live support email before release
const PRIVACY_POLICY_URL = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL || 'https://orangeelixirs.com/privacy'; // Replace with live Privacy Policy URL before release

export default function LegalScreen() {
  return <StudioScreen header>
    <Text accessibilityRole="header" style={studioStyles.heading}>Legal & policies</Text>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Educational disclaimer</Text>
      <Text style={studioStyles.body}>
        Orange Elixirs provides market education only. Course materials are not personalized investment advice, stock recommendations, or portfolio management services. Consult a qualified SEBI-registered advisor before making financial decisions.
      </Text>
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Privacy policy</Text>
      <Text style={studioStyles.body}>
        We store your Google or Apple account identifier, display name, email address (when provided), course enrollments, and purchase records to operate the service. Account information is kept private. You can request permanent account deletion at any time from Settings → Account options (recommended if you signed in with Apple so your Apple authorization token is also revoked) or via the web deletion page; deletion completes after 30 days unless you sign back in before then.
      </Text>
      <StudioButton
        title="View full privacy policy"
        secondary
        onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
      />
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Terms of use</Text>
      <Text style={studioStyles.body}>
        Course chapters are licensed strictly for personal study and may not be copied, shared, or redistributed.
      </Text>
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Contact & support</Text>
      <Text selectable style={studioStyles.body}>
        Need help with your purchases or account? Contact us at {SUPPORT_EMAIL}.
      </Text>
      <StudioButton
        title={`Email ${SUPPORT_EMAIL}`}
        secondary
        onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})}
      />
    </View>
  </StudioScreen>;
}
