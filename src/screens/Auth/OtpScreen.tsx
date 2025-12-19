import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert, KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';

type Params = { email: string; mode?: 'login' | 'signup' };

export default function OtpScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<Record<string, Params>, string>>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 90 : Math.max(height * 0.05, 40);
  const fieldWidth = Math.min(width * 0.92, 520);
  const actionWidth = Math.min(width * 0.9, 460);
  const email = route.params?.email || '';
  const mode = route.params?.mode || 'login';
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);

  const dynamicStyles = React.useMemo(
    () => ({ field: { width: fieldWidth }, action: { width: actionWidth } }),
    [actionWidth, fieldWidth],
  );

  const verify = async () => {
    if (!email || !code) {
      Alert.alert('Missing info', 'Enter the code sent to your email.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: mode === 'signup' ? 'signup' : 'email',
    });
    setLoading(false);
    if (error) {
      Alert.alert('Verification failed', error.message);
      return;
    }
    navigation.navigate('Login');
  };

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRowCenter}>
          <Text style={s.headerTitle}>Enter Code</Text>
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset}>
        <View style={[s.formArea, { paddingBottom: Math.max(height * 0.1, 60) }]}>
          <Text style={[s.label, dynamicStyles.field]}>Email</Text>
          <Text style={[s.emailText, dynamicStyles.field]}>{email}</Text>

          <Text style={[s.label, dynamicStyles.field]}>6-digit code</Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="------"
            placeholderTextColor="#bdbdbd"
            keyboardType="number-pad"
            style={[s.input, dynamicStyles.field]}
            maxLength={6}
          />

          <TouchableOpacity style={[s.primaryBtn, dynamicStyles.action]} onPress={verify} disabled={loading}>
            <Text style={s.primaryText}>{loading ? 'Verifying...' : 'Verify'}</Text>
            <EvilIcons name="arrow-right" size={32} color="#ffffff" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRowCenter: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  headerTitle: { color: '#ffffff', fontSize: 20, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold', textAlign: 'center' },

  formArea: { flex: 1, paddingHorizontal: 16, paddingTop: 12, justifyContent: 'center', alignItems: 'center' },
  label: { color: '#d3d3d3', fontSize: 14, marginBottom: 6, marginTop: 10, fontFamily: 'Quicksand-SemiBold', alignSelf: 'flex-start' },
  emailText: { color: '#efefef', fontFamily: 'Quicksand-SemiBold', marginBottom: 6, alignSelf: 'flex-start' },
  input: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold', letterSpacing: 6, textAlign: 'center' },

  primaryBtn: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, alignSelf: 'center' },
  primaryText: { color: '#ffffff', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
});
