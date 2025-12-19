import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TextInput, ScrollView } from 'react-native';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';

type SplitParticipant = { id: string; friend_id: string | null; friend_name: string; share: number; paid_at?: string | null };
type SplitCategory = 'food' | 'entertainment';
type SplitRecord = {
  id: string;
  split_date: string;
  total_amount: number;
  category: SplitCategory;
  split_participants: SplitParticipant[];
};

const CATEGORY_LABELS: Record<SplitCategory, string> = {
  food: 'Food',
  entertainment: 'Entertainment',
};

const CATEGORY_COLORS: Record<SplitCategory, string> = {
  food: '#27ae60',
  entertainment: '#e67e22',
};

export default function SplitBillScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const listWidth = Math.min(width * 0.94, 700);

  const [records, setRecords] = useState<SplitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterName, setFilterName] = useState<string>('');
  const [filterFrom, setFilterFrom] = useState<string | null>(null);
  const [filterTo, setFilterTo] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [friends, setFriends] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);
  const [showFriendsPicker, setShowFriendsPicker] = useState(false);

  const dynamicStyles = React.useMemo(
    () => ({
      listContent: {
        paddingHorizontal: Math.max((width - listWidth) / 2, 12),
        paddingBottom: Math.max(height * 0.12, 160),
        width: '100%',
        alignSelf: 'center',
      },
      recordCard: { width: listWidth, alignSelf: 'center' },
      fab: { right: Math.max((width - listWidth) / 2 + 20, 20), bottom: Math.max(height * 0.04, 24) },
    }),
    [height, listWidth, width],
  );

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from('splits')
      .select('id, split_date, total_amount, category, split_participants(id, friend_id, friend_name, share, paid_at)')
      .order('split_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (filterFrom) query = query.gte('split_date', filterFrom);
    if (filterTo) query = query.lte('split_date', filterTo);
    const { data, error } = await query;
    if (error) {
      Alert.alert('Error', error.message);
    } else {
      const mapped = ((data as any[]) ?? []).map((row) => {
        const rawCategory = (row.category ?? 'food') as string;
        const normalizedCategory: SplitCategory = rawCategory === 'entertainment'
          ? 'entertainment'
          : rawCategory === 'sin'
          ? 'entertainment'
          : 'food';
        return {
          id: row.id,
          split_date: row.split_date,
          total_amount: row.total_amount,
          category: normalizedCategory,
          split_participants: (row.split_participants ?? []) as SplitParticipant[],
        };
      });
      const filteredByName = filterName.trim()
        ? mapped.filter((r) => r.split_participants.some((p) => p.friend_name.toLowerCase().includes(filterName.trim().toLowerCase())))
        : mapped;
      const filteredByFriend = selectedFriendId
        ? filteredByName.filter((r) => r.split_participants.some((p) => p.friend_id === selectedFriendId))
        : filteredByName;
      const filteredByStatus = filteredByFriend.filter((r) => {
        if (statusFilter === 'all') return true;
        const allPaid = r.split_participants.every((p) => Boolean(p.paid_at));
        return statusFilter === 'paid' ? allPaid : !allPaid;
      });
      setRecords(filteredByStatus);
    }
    setLoading(false);
  }, [filterName, filterFrom, filterTo, statusFilter, selectedFriendId]);

  const loadFriends = useCallback(async () => {
    const { data, error } = await supabase
      .from('friends')
      .select('id, name')
      .order('name', { ascending: true });
    if (!error && Array.isArray(data)) {
      setFriends(data as any);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      load();
    });
    load();
    loadFriends();
    return unsubscribe;
  }, [navigation, load, loadFriends]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const confirmDelete = (id: string) => {
    Alert.alert('Delete split', 'Are you sure you want to delete this record?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteRecord(id) },
    ]);
  };

  const deleteRecord = async (id: string) => {
    const { error } = await supabase.rpc('delete_split', { p_split_id: id });
    if (error) Alert.alert('Error', error.message);
    else load();
  };

  const renderRow = ({ item }: { item: SplitRecord }) => (
    <View style={[s.recordCard, dynamicStyles.recordCard]}>
      <View style={s.recordHeader}>
        <View>
          <Text style={s.recordDate}>{item.split_date}</Text>
          <View style={[s.categoryChip, { backgroundColor: CATEGORY_COLORS[item.category] }]}>
            <Text style={s.categoryChipText}>{CATEGORY_LABELS[item.category]}</Text>
          </View>
        </View>
        <View style={s.amountRow}>
          <Text style={s.recordAmount}>₹{Number(item.total_amount).toFixed(2)}</Text>
          <TouchableOpacity onPress={() => confirmDelete(item.id)} style={s.trashBtn}>
            <EvilIcons name="trash" size={24} color="#7f8c8d" />
          </TouchableOpacity>
        </View>
      </View>
      <View style={s.tableHeader}>
        <Text style={[s.cell, { flex: 2 }]}>Name</Text>
        <Text style={[s.cell, { flex: 1, textAlign: 'right' }]}>Share</Text>
        <Text style={[s.cell, { flex: 1, textAlign: 'right' }]}>Status</Text>
      </View>
      {item.split_participants.map((p) => (
        <View key={p.id} style={s.tableRow}>
          <Text style={[s.cell, { flex: 2 }]}>{p.friend_name}</Text>
          <Text style={[s.cell, { flex: 1, textAlign: 'right' }]}>₹{Number(p.share).toFixed(2)}</Text>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            {p.paid_at ? (
              <TouchableOpacity
                style={[s.payBtn, s.payBtnGreen]}
                onPress={async () => {
                  const { error } = await supabase.rpc('unmark_split_participant_paid', { p_participant_id: p.id });
                  if (error) Alert.alert('Error', error.message); else load();
                }}
              >
                <Text style={[s.payBtnTextLight]}>Mark Unpaid</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={s.payBtn}
                onPress={async () => {
                  const { error } = await supabase.rpc('mark_split_participant_paid', { p_participant_id: p.id });
                  if (error) Alert.alert('Error', error.message); else load();
                }}
              >
                <Text style={s.payBtnText}>Mark Paid</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}
    </View>
  );

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={s.iconBtn}>
            <EvilIcons name="chevron-left" size={30} color="#ffffff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Split Bill</Text>
          <View style={[s.iconBtn, { alignItems: 'flex-end' }]} />
        </View>
        <View style={s.searchBox}>
          <EvilIcons name="search" size={20} color="#bdbdbd" />
          <TextInput
            value={filterName}
            onChangeText={setFilterName}
            placeholder="Search by participant"
            placeholderTextColor="#bdbdbd"
            style={s.searchInput}
            returnKeyType="search"
          />
          {filterName ? (
            <TouchableOpacity onPress={() => setFilterName('')} style={s.clearBtn}>
              <EvilIcons name="close" size={20} color="#bdbdbd" />
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={s.filterWrap}>
          <TouchableOpacity
            style={[s.filterChip, statusFilter === 'all' && s.filterChipActive]}
            onPress={() => setStatusFilter('all')}
            activeOpacity={0.85}
          >
            <Text style={[s.filterChipText, statusFilter === 'all' && s.filterChipTextActive]}>All</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, statusFilter === 'pending' && s.filterChipActive]}
            onPress={() => setStatusFilter('pending')}
            activeOpacity={0.85}
          >
            <Text style={[s.filterChipText, statusFilter === 'pending' && s.filterChipTextActive]}>Pending</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, statusFilter === 'paid' && s.filterChipActive]}
            onPress={() => setStatusFilter('paid')}
            activeOpacity={0.85}
          >
            <Text style={[s.filterChipText, statusFilter === 'paid' && s.filterChipTextActive]}>Paid</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.filterChip, selectedFriendId && s.filterChipActive]}
            onPress={() => setShowFriendsPicker((v) => !v)}
            activeOpacity={0.85}
          >
            <Text style={[s.filterChipText, selectedFriendId && s.filterChipTextActive]}>
              {selectedFriendId ? (friends.find((f) => f.id === selectedFriendId)?.name ?? 'Friend') : 'Friend'}
            </Text>
          </TouchableOpacity>

          {selectedFriendId ? (
            <TouchableOpacity
              style={[s.filterChip, s.filterChipActive]}
              onPress={() => setSelectedFriendId(null)}
              activeOpacity={0.85}
            >
              <Text style={[s.filterChipText, s.filterChipTextActive]}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {showFriendsPicker ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            {friends.map((f) => (
              <TouchableOpacity
                key={f.id}
                style={[s.friendChip, selectedFriendId === f.id && s.friendChipActive]}
                onPress={() => {
                  setSelectedFriendId(f.id);
                  setShowFriendsPicker(false);
                }}
                activeOpacity={0.85}
              >
                <Text style={[s.friendChipText, selectedFriendId === f.id && s.friendChipTextActive]}>{f.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
      </SafeAreaView>

      <View style={s.listArea}>
        {loading ? (
          <View style={s.loadingState}>
            <ActivityIndicator color="#1a1a1a" />
          </View>
        ) : (
          <>
            <FlatList
              data={records}
              keyExtractor={(it) => it.id}
              renderItem={renderRow}
              contentContainerStyle={[{ paddingTop: 12, paddingBottom: 90 }, dynamicStyles.listContent]}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
              ListEmptyComponent={<Text style={s.emptySection}>No splits recorded yet</Text>}
            />
            {statusFilter === 'pending' || selectedFriendId ? (
              <View style={s.totalBar}>
                <Text style={s.totalText}>Total: ₹{records
                  .reduce((sum, r) => sum + r.split_participants
                    .filter((p) => (!p.paid_at) && (!selectedFriendId || p.friend_id === selectedFriendId))
                    .reduce((s, p) => s + Number(p.share || 0), 0)
                  , 0)
                  .toFixed(2)}
                </Text>
              </View>
            ) : null}
          </>
        )}
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Add split"
        style={[s.fab, dynamicStyles.fab]}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('AddSplit')}
      >
        <EvilIcons name="plus" size={28} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#d9d6cf' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  iconBtn: { width: 44, padding: 6 },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
  // Search (match DoList style)
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2a2a2a',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    color: '#efefef',
    fontFamily: 'Quicksand-SemiBold',
    fontSize: 14,
  },
  clearBtn: { padding: 4 },

  // Filter chips (match DoList style)
  filterWrap: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, flexDirection: 'row' },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 0,
    backgroundColor: 'transparent',
    marginRight: 10,
  },
  filterChipActive: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1 },
  filterChipText: { color: '#7f8c8d', fontSize: 13, fontFamily: 'Quicksand-SemiBold' },
  filterChipTextActive: { color: '#ffffff' },

  // Sort row (match DoList style)
  sortRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  sortLabel: { color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', fontSize: 13 },
  sortOptions: { flexDirection: 'row', alignItems: 'center' },
  sortChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 0,
    marginLeft: 8,
  },
  sortChipActive: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1 },
  sortChipText: { color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', fontSize: 12 },
  sortChipTextActive: { color: '#ffffff' },

  friendChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 0,
    backgroundColor: 'transparent',
    marginRight: 8,
  },
  friendChipActive: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1 },
  friendChipText: { color: '#7f8c8d', fontFamily: 'Quicksand-SemiBold', fontSize: 12 },
  friendChipTextActive: { color: '#ffffff' },

  // Legacy inputs kept (not used now but harmless)
  filterBar: { paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'flex-end' },
  filterChipBox: { flex: 1 },
  filterLabel: { color: '#efefef', fontSize: 12, fontFamily: 'Quicksand-SemiBold', marginBottom: 6 },
  filterInput: { borderWidth: 1, borderColor: '#efefef', borderRadius: 10, paddingHorizontal: 10, height: 40, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold' },
  refreshBtn: { backgroundColor: '#efefef', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16, justifyContent: 'center' },
  refreshBtnText: { color: '#1a1a1a', fontFamily: 'Quicksand-SemiBold', fontSize: 13 },

  listArea: { flex: 1 },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptySection: { textAlign: 'center', color: '#666', fontFamily: 'Quicksand-SemiBold', marginTop: 0 },

  recordCard: { backgroundColor: '#fff', borderRadius: 10, marginBottom: 12, padding: 12, elevation: 1 },
  recordHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  recordDate: { color: '#666', fontSize: 12, fontFamily: 'Quicksand-SemiBold' },
  categoryChip: { alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, marginTop: 6 },
  categoryChipText: { color: '#1a1a1a', fontSize: 12, fontFamily: 'Quicksand-Bold' },
  amountRow: { flexDirection: 'row', alignItems: 'center' },
  recordAmount: { color: '#1a1a1a', fontSize: 16, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
  trashBtn: { marginLeft: 8, padding: 4 },
  tableHeader: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#eee', paddingVertical: 6 },
  tableRow: { flexDirection: 'row', paddingVertical: 6 },
  cell: { color: '#1a1a1a', fontSize: 13, fontFamily: 'Quicksand-SemiBold' },
  payBtn: { backgroundColor: '#efefef', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 10, alignSelf: 'flex-end' },
  payBtnText: { color: '#1a1a1a', fontFamily: 'Quicksand-SemiBold', fontSize: 12, textAlign: 'right' },
  payBtnTextLight: { color: '#ffffff', fontFamily: 'Quicksand-SemiBold', fontSize: 12, textAlign: 'right' },
  payBadge: { borderRadius: 999, paddingVertical: 4, paddingHorizontal: 8, alignSelf: 'flex-end' },
  payBadgeText: { fontFamily: 'Quicksand-SemiBold', fontSize: 12 },
  payBtnGreen: { backgroundColor: '#27ae60' },
  totalBar: { position: 'absolute', left: 80, right: 80, bottom: 20, backgroundColor: '#1a1a1a', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  totalText: { color: '#ffffff', fontFamily: 'Quicksand-Bold', fontSize: 14 },
  fab: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
