import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native';
import { launchImageLibrary, Asset } from 'react-native-image-picker';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { BUY_IMAGES_BUCKET } from '../config';

export default function AddBuyItemScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 90 : Math.max(height * 0.05, 50);
  const fieldWidth = Math.min(width * 0.92, 600);
  const actionWidth = Math.min(width * 0.9, 480);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [link, setLink] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageBase64, setImageBase64] = useState<string | undefined>(undefined);
  const [imageType, setImageType] = useState<string | undefined>(undefined);
  const [imageFileName, setImageFileName] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  const dynamicStyles = React.useMemo(
    () => ({
      fieldWidth: { width: fieldWidth },
      actionWidth: { width: actionWidth },
      actionRow: { paddingHorizontal: Math.max((width - actionWidth) / 2, 16) },
    }),
    [actionWidth, fieldWidth, width],
  );

  const onUploadImage = async () => {
    try {
      const res = await launchImageLibrary({ mediaType: 'photo', quality: 0.9, selectionLimit: 1, includeBase64: true });
      if (res.didCancel) return;
      const asset: Asset | undefined = res.assets && res.assets[0];
      if (asset?.uri) {
        setImageUrl(asset.uri);
        setImageBase64(asset.base64);
        setImageType(asset.type);
        setImageFileName(asset.fileName || undefined);
      } else {
        Alert.alert('No image selected');
      }
    } catch (e: any) {
      Alert.alert('Image Picker Error', e?.message || 'Failed to pick image');
    }
  };

  const submit = async () => {
    const initialPrice = price ? parseFloat(price.replace(/,/g, '.')) : undefined;
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      let imageUrlToStore: string | null = null;
      if (imageBase64) {
        const contentType = imageType || 'image/jpeg';
        const extFromType = contentType.split('/')[1] || 'jpg';
        const extFromName = imageFileName?.split('.').pop();
        const ext = (extFromName || extFromType || 'jpg').toLowerCase();

        const { data: userData } = await supabase.auth.getUser();
        const uid = userData?.user?.id || 'anon';
        const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const path = `${uid}/${fileName}`;

        const arrayBuffer = base64ToArrayBuffer(imageBase64);

        const { error: uploadError } = await supabase
          .storage
          .from(BUY_IMAGES_BUCKET)
          .upload(path, arrayBuffer, { contentType, upsert: false });
        if (uploadError) {
          throw uploadError;
        }
        const { data: pub } = supabase.storage.from(BUY_IMAGES_BUCKET).getPublicUrl(path);
        imageUrlToStore = pub?.publicUrl || null;
      } else if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
        imageUrlToStore = imageUrl;
      }

      const { error } = await supabase.rpc('create_buy_item', {
        p_name: name,
        p_link: link || null,
        p_image_url: imageUrlToStore,
        p_initial_price: initialPrice ?? null,
        p_price_date: new Date().toISOString().slice(0, 10),
      });
      if (error) {
        Alert.alert('Error', error.message);
      } else {
        navigation.goBack();
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to add item');
    } finally {
      setSubmitting(false);
    }
  };

  function base64ToArrayBuffer(base64: string): ArrayBuffer {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    let b64 = base64.replace(/[^A-Za-z0-9+/=]/g, '');
    let bufferLength = b64.length * 0.75;
    if (b64.endsWith('==')) bufferLength -= 2;
    else if (b64.endsWith('=')) bufferLength -= 1;
    const bytes = new Uint8Array(bufferLength);
    let p = 0;
    for (let i = 0; i < b64.length; i += 4) {
      const enc1 = chars.indexOf(b64[i]);
      const enc2 = chars.indexOf(b64[i + 1]);
      const enc3 = chars.indexOf(b64[i + 2]);
      const enc4 = chars.indexOf(b64[i + 3]);
      const chr1 = (enc1 << 2) | (enc2 >> 4);
      const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
      const chr3 = ((enc3 & 3) << 6) | enc4;
      bytes[p++] = chr1;
      if (enc3 !== 64) bytes[p++] = chr2;
      if (enc4 !== 64) bytes[p++] = chr3;
    }
    return bytes.buffer;
  }

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={s.iconBtn}>
            <EvilIcons name="chevron-left" size={30} color="#ffffff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Add Item</Text>
          <View style={s.iconBtn} />
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset}>
        <ScrollView contentContainerStyle={[s.formArea, { paddingBottom: Math.max(height * 0.08, 40) }]} keyboardShouldPersistTaps="handled">
          <Text style={[s.label, dynamicStyles.fieldWidth]}>Name*</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Item name" placeholderTextColor="#bdbdbd" style={[s.input, dynamicStyles.fieldWidth]} />

          <Text style={[s.label, dynamicStyles.fieldWidth]}>Initial Price</Text>
          <TextInput value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor="#bdbdbd" style={[s.input, dynamicStyles.fieldWidth]} />

          <Text style={[s.label, dynamicStyles.fieldWidth]}>Link</Text>
          <TextInput value={link} onChangeText={setLink} placeholder="https://" placeholderTextColor="#bdbdbd" style={[s.input, dynamicStyles.fieldWidth]} />

          <Text style={[s.label, dynamicStyles.fieldWidth]}>Image URL</Text>
          <TextInput value={imageUrl} onChangeText={setImageUrl} placeholder="https://" placeholderTextColor="#bdbdbd" style={[s.input, dynamicStyles.fieldWidth]} />

          {!!imageUrl && (
            <View style={s.previewWrap}>
              <Image source={{ uri: imageUrl }} style={[s.preview, { width: Math.min(fieldWidth, 160), height: Math.min(fieldWidth, 160) }]} />
            </View>
          )}

          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Upload image from device" style={[s.uploadBtn, dynamicStyles.fieldWidth]} activeOpacity={0.85} onPress={onUploadImage}>
            <EvilIcons name="image" size={24} color="#1a1a1a" />
            <Text style={s.uploadText}>Upload Image</Text>
          </TouchableOpacity>
        </ScrollView>

        <SafeAreaView edges={['bottom']}>
          <View style={[s.addRow, dynamicStyles.actionRow]}>
            <TouchableOpacity style={[s.addBtn, dynamicStyles.actionWidth]} onPress={submit} disabled={!name.trim() || submitting}>
              <Text style={s.addText}>{submitting ? 'Saving…' : 'Add'}</Text>
              <EvilIcons name="arrow-right" size={32} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  iconBtn: { width: 44, padding: 6 },
  headerTitle: { color: '#ffffff', fontSize: 20, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
  formArea: { paddingHorizontal: 0, paddingTop: 12, alignItems: 'center' },
  label: { color: '#d3d3d3', fontSize: 14, marginBottom: 6, marginTop: 10, fontFamily: 'Quicksand-SemiBold' },
  input: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold' },
  previewWrap: { alignItems: 'center', marginTop: 12 },
  preview: { borderRadius: 12, backgroundColor: '#2a2a2a' },
  uploadBtn: { marginTop: 24, backgroundColor: '#efefef', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  uploadText: { color: '#1a1a1a', fontSize: 14, fontFamily: 'Quicksand-SemiBold' },
  addRow: { paddingVertical: 16 },
  addBtn: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, alignSelf: 'center' },
  addText: { color: '#ffffff', fontSize: 18, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
});
