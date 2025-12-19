import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';

export type BuyItem = {
  id: string;
  name: string;
  link?: string; // legacy single link (kept for compatibility)
  imageUrl?: string;
  prices: { date: string; value: number }[];
  links: { id: string; url: string; created_at: string }[];
};

export default function BuyListScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 80 : Math.max(height * 0.05, 40);

  const [items, setItems] = useState<BuyItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addPriceInputs, setAddPriceInputs] = useState<Record<string, string>>({});
  const [addLinkInputs, setAddLinkInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const listWidth = Math.min(width * 0.98, 640);
  const fabRight = Math.max((width - listWidth) / 2 + 20, 20);
  const fabBottom = Math.max(height * 0.04, 24);

  const dynamicStyles = React.useMemo(
    () => ({
      cardArea: { width: listWidth, alignSelf: 'center', paddingBottom: Math.max(height * 0.08, 120) },
      itemCard: { borderRadius: Math.max(10, width * 0.02) },
      fab: { right: fabRight, bottom: fabBottom },
    }),
    [fabBottom, fabRight, height, listWidth, width],
  );

  const latestPrice = (it: BuyItem) => (it.prices.length ? it.prices[it.prices.length - 1].value : 0);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('buy_items')
      .select('id, name, link, image_url, buy_item_prices(value, price_date, created_at), buy_item_links(id, url, created_at)')
      .order('created_at', { ascending: false })
      .order('created_at', { foreignTable: 'buy_item_prices', ascending: true });
    if (error) {
      Alert.alert('Error', error.message);
      setItems([]);
    } else {
      const mapped: BuyItem[] = (data as any[]).map((row) => ({
        id: row.id,
        name: row.name,
        link: row.link ?? undefined,
        imageUrl: row.image_url ?? undefined,
        prices: (row.buy_item_prices || []).map((p: any) => ({ date: p.price_date, value: Number(p.value) })),
        links: (row.buy_item_links || []).map((l: any) => ({ id: l.id, url: String(l.url), created_at: l.created_at })),
      }));
      setItems(mapped);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      load();
    });
    load();
    return unsubscribe;
  }, [navigation, load]);

  const handleAddPrice = async (id: string, value: number) => {
    const { error } = await supabase.rpc('add_buy_price', {
      p_item_id: id,
      p_value: value,
      p_date: new Date().toISOString().slice(0, 10),
    });
    if (error) Alert.alert('Error', error.message);
    else load();
  };

  const confirmDelete = (id: string) => {
    Alert.alert('Delete item', 'Are you sure you want to delete this item?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteItem(id) },
    ]);
  };

  const deleteItem = async (id: string) => {
    const { error } = await supabase.rpc('delete_buy_item', { p_item_id: id });
    if (error) Alert.alert('Error', error.message);
    else load();
  };

  const handleAddLink = async (id: string, url: string) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    const { error } = await supabase.rpc('add_buy_link', {
      p_item_id: id,
      p_url: trimmed,
    });
    if (error) Alert.alert('Error', error.message);
    else {
      setAddLinkInputs((prev) => ({ ...prev, [id]: '' }));
      load();
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    const { error } = await supabase.rpc('delete_buy_link', { p_link_id: linkId });
    if (error) Alert.alert('Error', error.message);
    else load();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset}>
      <View style={s.container}>
        <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
        <SafeAreaView edges={['top']} style={s.headerArea}>
          <View style={s.headerRow}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={s.iconBtn}>
              <EvilIcons name="chevron-left" size={30} color="#ffffff" />
            </TouchableOpacity>
            <Text style={s.headerTitle}>Buy List</Text>
            <View style={[s.iconBtn, { alignItems: 'flex-end' }]} />
          </View>
        </SafeAreaView>

        <ScrollView contentContainerStyle={[s.cardArea, dynamicStyles.cardArea]} keyboardShouldPersistTaps="handled">
          {loading ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color="#1a1a1a" />
            </View>
          ) : items.length === 0 ? (
            <Text style={{ textAlign: 'center', color: '#666', fontFamily: 'Quicksand-SemiBold' }}>No items yet</Text>
          ) : items.map((it) => (
            <View key={it.id} style={[s.itemCard, dynamicStyles.itemCard]}>
              <TouchableOpacity style={s.itemRow} onPress={() => setExpandedId(expandedId === it.id ? null : it.id)}>
                {it.imageUrl ? (
                  <Image source={{ uri: it.imageUrl }} style={s.thumb} />
                ) : (
                  <View style={[s.thumb, { backgroundColor: '#2e2e2e', alignItems: 'center', justifyContent: 'center' }]}>
                    <EvilIcons name="image" size={24} color="#888" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={s.itemTitle}>{it.name}</Text>
                  {!!it.link && (
                    <TouchableOpacity onPress={() => Linking.openURL(it.link!)}>
                      <Text numberOfLines={1} style={s.itemLink}>{it.link}</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.priceMain}>₹{latestPrice(it).toFixed(2)}</Text>
                  <EvilIcons name={expandedId === it.id ? 'chevron-up' : 'chevron-down'} size={26} color="#7f8c8d" />
                </View>
              </TouchableOpacity>

              {expandedId === it.id && (
                <View style={s.expandArea}>
                  <Text style={s.sectionTitle}>Price History</Text>
                  {it.prices.map((p, idx) => (
                    <View key={idx} style={s.historyRow}>
                      <Text style={s.historyDate}>{p.date}</Text>
                      <Text style={s.historyPrice}>₹{p.value.toFixed(2)}</Text>
                    </View>
                  ))}
                  <View style={s.addPriceRow}>
                    <TextInput
                      keyboardType="decimal-pad"
                      placeholder="Add price"
                      placeholderTextColor="#bdbdbd"
                      style={s.addPriceInput}
                      value={addPriceInputs[it.id] || ''}
                      onChangeText={(t) => setAddPriceInputs((prev) => ({ ...prev, [it.id]: t }))}
                      onSubmitEditing={() => {
                        const raw = addPriceInputs[it.id] || '';
                        const val = parseFloat(raw.replace(/,/g, '.'));
                        if (!isNaN(val)) {
                          handleAddPrice(it.id, val);
                          setAddPriceInputs((prev) => ({ ...prev, [it.id]: '' }));
                        }
                      }}
                    />
                    <TouchableOpacity
                      style={s.addPriceBtn}
                      onPress={() => {
                        const raw = addPriceInputs[it.id] || '';
                        const val = parseFloat(raw.replace(/,/g, '.'));
                        if (!isNaN(val)) {
                          handleAddPrice(it.id, val);
                          setAddPriceInputs((prev) => ({ ...prev, [it.id]: '' }));
                        }
                      }}
                    >
                      <EvilIcons name="plus" size={26} color="#1a1a1a" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => confirmDelete(it.id)} style={[s.addPriceBtn, { marginLeft: 6 }]}>
                      <EvilIcons name="trash" size={26} color="#1a1a1a" />
                    </TouchableOpacity>
                  </View>

                  <Text style={[s.sectionTitle, { marginTop: 12 }]}>Links</Text>
                  {(it.links || []).map((l) => (
                    <View key={l.id} style={s.historyRow}>
                      <TouchableOpacity onPress={() => Linking.openURL(l.url)} style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={s.itemLink}>{l.url}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteLink(l.id)}>
                        <EvilIcons name="trash" size={20} color="#7f8c8d" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  <View style={s.addPriceRow}>
                    <TextInput
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      placeholder="Add link (https://...)"
                      placeholderTextColor="#bdbdbd"
                      style={[s.addPriceInput, { height: 44 }]}
                      value={addLinkInputs[it.id] || ''}
                      onChangeText={(t) => setAddLinkInputs((prev) => ({ ...prev, [it.id]: t }))}
                      onSubmitEditing={() => {
                        const raw = (addLinkInputs[it.id] || '').trim();
                        if (raw) handleAddLink(it.id, raw);
                      }}
                    />
                    <TouchableOpacity
                      style={s.addPriceBtn}
                      onPress={() => {
                        const raw = (addLinkInputs[it.id] || '').trim();
                        if (raw) handleAddLink(it.id, raw);
                      }}
                    >
                      <EvilIcons name="link" size={22} color="#1a1a1a" />
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          ))}
        </ScrollView>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Add item"
          style={[s.fab, dynamicStyles.fab]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('AddBuyItem')}
        >
          <EvilIcons name="plus" size={28} color="#ffffff" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#d9d6cf' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  iconBtn: { width: 44, padding: 6 },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },

  cardArea: { flexGrow: 1, padding: 8 },
  itemCard: { backgroundColor: '#fff', marginBottom: 12, overflow: 'hidden', elevation: 1 },
  itemRow: { flexDirection: 'row', padding: 12, alignItems: 'center' },
  thumb: { width: 48, height: 48, borderRadius: 8, marginRight: 12 },
  itemTitle: { color: '#1a1a1a', fontSize: 14, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
  itemLink: { color: '#2d9cdb', fontSize: 12, marginTop: 2, fontFamily: 'Quicksand-SemiBold' },
  priceMain: { color: '#1a1a1a', fontSize: 16, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },

  expandArea: { borderTopWidth: 1, borderTopColor: '#eee', paddingHorizontal: 12, paddingBottom: 12 },
  sectionTitle: { color: '#666', fontSize: 12, marginTop: 8, marginBottom: 6, fontFamily: 'Quicksand-SemiBold' },
  historyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  historyDate: { color: '#666', fontSize: 12, fontFamily: 'Quicksand-SemiBold' },
  historyPrice: { color: '#1a1a1a', fontSize: 13, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
  addPriceRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  addPriceInput: { flex: 1, height: 40, borderRadius: 8, borderWidth: 1, borderColor: '#ddd', paddingHorizontal: 10, backgroundColor: '#fafafa', color: '#1a1a1a', fontFamily: 'Quicksand-SemiBold' },
  addPriceBtn: { width: 40, height: 40, borderRadius: 20, marginLeft: 8, backgroundColor: '#efefef', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#dcdcdc' },
  fab: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
