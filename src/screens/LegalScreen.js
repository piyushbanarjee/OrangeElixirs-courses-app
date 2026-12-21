import React from 'react';
import { Text, View } from 'react-native';
import { StudioScreen, studioStyles } from '../components/StudioScreen';

export default function LegalScreen() {
  return <StudioScreen header>
    <Text accessibilityRole="header" style={studioStyles.heading}>Legal & policies</Text>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Educational disclaimer</Text>
      <Text style={studioStyles.body}>
        Orange Elixirs provides market education only. Course materials and community discussions are not personalized investment advice, stock recommendations, or portfolio management services. Consult a qualified SEBI-registered advisor before making financial decisions.
      </Text>
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Privacy policy</Text>
      <Text style={studioStyles.body}>
        We store your Google or Apple account identifier, name, email address, course enrollments, purchase records, and forum contributions to operate the service. Member email addresses are kept private and are not shown to other learners. You can request permanent account deletion at any time from Settings.
      </Text>
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Terms of use</Text>
      <Text style={studioStyles.body}>
        Course chapters are licensed strictly for personal study and may not be copied, shared, or redistributed. Community posts must remain respectful and lawful; moderators may remove violating content or suspend forum access.
      </Text>
    </View>
  </StudioScreen>;
}
