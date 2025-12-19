import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert, KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';

export default function SignupScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 90 : Math.max(height * 0.05, 40);
  const fieldWidth = Math.min(width * 0.92, 520);
  const actionWidth = Math.min(width * 0.9, 460);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const dynamicStyles = React.useMemo(
    () => ({
      fieldWidth: { width: fieldWidth },
      actionWidth: { width: actionWidth },
    }),
    [actionWidth, fieldWidth],
  );

  const sendSignupLink = async () => {
    if (!email) {
      Alert.alert('Missing email', 'Please enter your email');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    setLoading(false);
    if (error) {
      Alert.alert('Failed to send', error.message);
    } else {
      navigation.navigate('OTP', { email, mode: 'signup' });
    }
  };

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRowCenter}>
          <Text style={s.headerTitle}>Create Account</Text>
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset}>
        <View style={[s.formArea, { paddingBottom: Math.max(height * 0.1, 60) }]}>
          <Text style={[s.label, dynamicStyles.fieldWidth]}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor="#bdbdbd"
            keyboardType="email-address"
            autoCapitalize="none"
            style={[s.input, dynamicStyles.fieldWidth]}
          />

          <TouchableOpacity style={[s.primaryBtn, dynamicStyles.actionWidth]} onPress={sendSignupLink} disabled={loading}>
            <Text style={s.primaryText}>{loading ? 'Sending...' : 'Send Sign-Up OTP'}</Text>
            <EvilIcons name="arrow-right" size={32} color="#ffffff" />
          </TouchableOpacity>

          <TouchableOpacity style={s.linkRow} onPress={() => navigation.navigate('Login') }>
            <Text style={s.linkText}>Already have an account? Sign in</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  headerRowCenter: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  iconBtn: { width: 44, padding: 6 },
  headerTitle: { color: '#ffffff', fontSize: 20, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold', textAlign: 'center' },

  formArea: { flex: 1, paddingHorizontal: 16, paddingTop: 12, justifyContent: 'center', alignItems: 'center' },
  label: { color: '#d3d3d3', fontSize: 14, marginBottom: 6, marginTop: 10, fontFamily: 'Quicksand-SemiBold', alignSelf: 'flex-start' },
  input: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold' },

  primaryBtn: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, alignSelf: 'center' },
  primaryText: { color: '#ffffff', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
  linkRow: { alignItems: 'center', marginTop: 16 },
  linkText: { color: '#bdbdbd', fontSize: 13, fontFamily: 'Quicksand-SemiBold' },
});
