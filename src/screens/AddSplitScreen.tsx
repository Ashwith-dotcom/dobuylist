import EvilIcons from '@react-native-vector-icons/evil-icons';
import React, { useCallback, useMemo, useState , useEffect } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Alert,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../lib/supabase';

type Friend = { id: string; name: string };
type SplitCategory = 'food' | 'entertainment';
const CATEGORY_OPTIONS: { key: SplitCategory; label: string }[] = [
  { key: 'food', label: 'Food' },
  { key: 'entertainment', label: 'Entertainment' },
];

type CategoryState = {
  amount: string;
  selected: string[];
  weights: Record<string, number>;
  overrides: Record<string, number>;
  shareInputs: Record<string, string>;
};

const createEmptyCategoryState = (): CategoryState => ({
  amount: '',
  selected: [],
  weights: {},
  overrides: {},
  shareInputs: {},
});

export default function AddSplitScreen() {
  const navigation = useNavigation<any>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 90 : Math.max(height * 0.05, 50);
  const formWidth = Math.min(width * 0.92, 640);
  const actionWidth = Math.min(width * 0.9, 520);

  const [friends, setFriends] = useState<Friend[]>([]);
  const [newFriend, setNewFriend] = useState('');
  const [category, setCategory] = useState<SplitCategory>('food');
  const [formByCategory, setFormByCategory] = useState<Record<SplitCategory, CategoryState>>({
    food: createEmptyCategoryState(),
    entertainment: createEmptyCategoryState(),
  });

  const dynamicStyles = useMemo(
    () => ({
      formArea: { paddingHorizontal: Math.max((width - formWidth) / 2, 16), paddingBottom: Math.max(height * 0.1, 48) },
      inputWidth: { width: formWidth },
      categoryRow: { width: formWidth },
      partRow: { width: formWidth },
      addFriendRow: { width: formWidth },
      adjustWrap: { width: formWidth },
      addRow: { paddingHorizontal: Math.max((width - actionWidth) / 2, 16) },
      addBtn: { width: actionWidth },
    }),
    [actionWidth, formWidth, height, width],
  );

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from('friends').select('id,name').order('name');
      if (error) Alert.alert('Error', error.message);
      else setFriends((data as Friend[]) ?? []);
    })();
  }, []);

  const currentState = formByCategory[category];

  const updateCurrentState = useCallback(
    (updater: (prev: CategoryState) => CategoryState) => {
      setFormByCategory((prev) => ({ ...prev, [category]: updater(prev[category]) }));
    },
    [category],
  );

  const setAmount = (value: string) => updateCurrentState((prev) => ({ ...prev, amount: value }));

  const toggle = (id: string) => {
    updateCurrentState((prev) => {
      if (prev.selected.includes(id)) {
        const nextSelected = prev.selected.filter((x) => x !== id);
        const nextWeights = { ...prev.weights };
        const nextOverrides = { ...prev.overrides };
        const nextShareInputs = { ...prev.shareInputs };
        delete nextWeights[id];
        delete nextOverrides[id];
        delete nextShareInputs[id];
        return {
          ...prev,
          selected: nextSelected,
          weights: nextWeights,
          overrides: nextOverrides,
          shareInputs: nextShareInputs,
        };
      }
      return {
        ...prev,
        selected: [...prev.selected, id],
        weights: { ...prev.weights, [id]: prev.weights[id] ?? 1 },
      };
    });
  };

  const bump = (id: string, delta: number) => {
    updateCurrentState((prev) => ({
      ...prev,
      weights: { ...prev.weights, [id]: Math.max(0, (prev.weights[id] ?? 1) + delta) },
    }));
  };

  const equalize = () => {
    updateCurrentState((prev) => {
      const nextWeights: Record<string, number> = {};
      prev.selected.forEach((id) => {
        nextWeights[id] = 1;
      });
      return {
        ...prev,
        weights: nextWeights,
        overrides: {},
        shareInputs: {},
      };
    });
  };

  const computeDistribution = useCallback((state: CategoryState) => {
    const total = parseFloat(state.amount.replace(/,/g, '.')) || 0;
    const sel = state.selected.slice();
    if (!sel.length || total <= 0) return sel.map((id) => ({ id, share: 0 }));

    const totalCents = Math.round(total * 100);
    let sumOverrideCents = 0;
    sel.forEach((id) => {
      const v = state.overrides[id];
      if (typeof v === 'number' && !isNaN(v)) {
        sumOverrideCents += Math.max(0, Math.round(v * 100));
      }
    });
    if (sumOverrideCents > totalCents) sumOverrideCents = totalCents;

    const remainingCents = totalCents - sumOverrideCents;
    const flexible = sel.filter((id) => state.overrides[id] == null);
    const weightSum = flexible.reduce((acc, id) => acc + Math.max(0, state.weights[id] ?? 1), 0) || 1;

    const result: { id: string; share: number }[] = [];
    let carry = remainingCents;
    flexible.forEach((id, idx) => {
      let cents = Math.floor(((state.weights[id] ?? 1) / weightSum) * remainingCents);
      if (idx === flexible.length - 1) cents = carry;
      carry -= cents;
      result.push({ id, share: cents / 100 });
    });

    sel.forEach((id) => {
      const v = state.overrides[id];
      if (v != null && !isNaN(v)) {
        result.push({ id, share: Math.max(0, Math.round(v * 100)) / 100 });
      }
    });

    const byId: Record<string, number> = {};
    result.forEach((r) => (byId[r.id] = r.share));
    return sel.map((id) => ({ id, share: byId[id] ?? 0 }));
  }, []);

  const currentDistribution = useMemo(() => computeDistribution(currentState), [computeDistribution, currentState]);

  const submit = async () => {
    const categories = (Object.keys(formByCategory) as SplitCategory[]).filter((cat) => {
      const state = formByCategory[cat];
      const amountValue = parseFloat(state.amount.replace(/,/g, '.'));
      return !isNaN(amountValue) && amountValue > 0 && state.selected.length > 0;
    });
    if (categories.length === 0) return;

    for (const cat of categories) {
      const state = formByCategory[cat];
      const amountValue = parseFloat(state.amount.replace(/,/g, '.'));
      const distribution = computeDistribution(state).map((d) => ({ friend_id: d.id, share: d.share }));
      const { error } = await supabase.rpc('create_split', {
        p_total: amountValue,
        p_distribution: distribution,
        p_date: new Date().toISOString().slice(0, 10),
        p_category: cat,
      });
      if (error) {
        Alert.alert('Error', error.message);
        return;
      }
    }
    navigation.goBack();
  };

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={s.iconBtn}>
            <EvilIcons name="chevron-left" size={30} color="#ffffff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Add Split</Text>
          <View style={s.iconBtn} />
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={keyboardOffset}>
        <ScrollView contentContainerStyle={[s.formArea, dynamicStyles.formArea]} keyboardShouldPersistTaps="handled">
          <Text style={[s.label, dynamicStyles.inputWidth]}>Category</Text>
          <View style={[s.categoryRow, dynamicStyles.categoryRow]}>
            {CATEGORY_OPTIONS.map((option) => {
              const active = option.key === category;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[s.categoryBtn, active ? s.categoryBtnActive : null]}
                  onPress={() => setCategory(option.key)}
                  activeOpacity={0.85}
                >
                  <Text style={[s.categoryText, active ? s.categoryTextActive : null]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[s.label, dynamicStyles.inputWidth]}>Total Amount*</Text>
          <TextInput
            value={currentState.amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor="#bdbdbd"
            style={[s.input, dynamicStyles.inputWidth]}
          />

          <Text style={[s.label, dynamicStyles.inputWidth]}>Participants</Text>
          {friends.map((f) => (
            <TouchableOpacity key={f.id} style={[s.partRow, dynamicStyles.partRow]} onPress={() => toggle(f.id)}>
              <View style={[s.checkbox, currentState.selected.includes(f.id) && s.checkboxChecked]} />
              <Text style={s.partName}>{f.name}</Text>
            </TouchableOpacity>
          ))}

          <View style={[s.addFriendRow, dynamicStyles.addFriendRow]}>
            <TextInput
              value={newFriend}
              onChangeText={setNewFriend}
              placeholder="Add new friend"
              placeholderTextColor="#bdbdbd"
              style={[s.input, { flex: 1 }]}
            />
            <TouchableOpacity
              accessibilityLabel="Add friend"
              style={s.addSmallBtn}
              onPress={async () => {
                const name = newFriend.trim();
                if (!name) return;
                const { data: auth } = await supabase.auth.getUser();
                const uid = auth.user?.id;
                if (!uid) return;
                const { data, error } = await supabase
                  .from('friends')
                  .insert([{ user_id: uid, name }])
                  .select('id,name')
                  .single();
                if (error) Alert.alert('Error', error.message);
                else {
                  setFriends((prev) => [...prev, data as Friend].sort((a, b) => a.name.localeCompare(b.name)));
                  setNewFriend('');
                }
              }}
            >
              <EvilIcons name="plus" size={22} color="#1a1a1a" />
            </TouchableOpacity>
          </View>

          {currentState.selected.length > 0 && parseFloat(currentState.amount || '0') > 0 && (
            <View style={[s.adjustWrap, dynamicStyles.adjustWrap]}>
              <View style={s.adjustHeaderRow}>
                <Text style={s.adjustTitle}>Adjust Shares</Text>
                <TouchableOpacity onPress={equalize} style={s.equalizeBtn}>
                  <Text style={s.equalizeText}>Equalize</Text>
                </TouchableOpacity>
              </View>
              {currentState.selected.map((id) => {
                const friend = friends.find((f) => f.id === id);
                if (!friend) return null;
                const share = currentDistribution.find((d) => d.id === id)?.share ?? 0;
                return (
                  <View key={id} style={s.adjustRow}>
                    <Text style={[s.partName, { flex: 1 }]}>{friend.name}</Text>
                    <View style={s.adjustControls}>
                      <TouchableOpacity onPress={() => bump(id, -1)} style={s.bumpBtn}>
                        <Text style={s.bumpText}>-</Text>
                      </TouchableOpacity>
                      <Text style={s.currency}>₹</Text>
                      <TextInput
                        value={currentState.shareInputs[id] ?? share.toFixed(2)}
                        onChangeText={(t) =>
                          updateCurrentState((prev) => ({
                            ...prev,
                            shareInputs: { ...prev.shareInputs, [id]: t },
                          }))
                        }
                        onEndEditing={() => {
                          updateCurrentState((prev) => {
                            const otherOverrides = Object.entries(prev.overrides).reduce((acc, [k, v]) => {
                              if (k === id) return acc;
                              return acc + (isNaN(v) ? 0 : v);
                            }, 0);
                            const maxForId = Math.max(
                              0,
                              (parseFloat(prev.amount.replace(/,/g, '.')) || 0) - otherOverrides,
                            );
                            const raw = prev.shareInputs[id] ?? '';
                            const val = Math.min(
                              maxForId,
                              Math.max(0, parseFloat(raw.replace(/,/g, '.')) || 0),
                            );
                            const rest = { ...prev.shareInputs };
                            delete rest[id];
                            return {
                              ...prev,
                              overrides: { ...prev.overrides, [id]: val },
                              shareInputs: rest,
                            };
                          });
                        }}
                        keyboardType="decimal-pad"
                        style={s.shareInput}
                        placeholderTextColor="#bdbdbd"
                      />
                      <TouchableOpacity onPress={() => bump(id, +1)} style={s.bumpBtn}>
                        <Text style={s.bumpText}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>

        <SafeAreaView edges={['bottom']}>
          <View style={[s.addRow, dynamicStyles.addRow]}>
            <TouchableOpacity style={[s.addBtn, dynamicStyles.addBtn]} onPress={submit}>
              <Text style={s.addText}>Split</Text>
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

  formArea: { paddingTop: 12, alignItems: 'center' },
  label: { color: '#d3d3d3', fontSize: 14, marginBottom: 6, marginTop: 10, fontFamily: 'Quicksand-SemiBold', alignSelf: 'flex-start' },
  categoryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  categoryBtn: { flex: 1, borderRadius: 999, borderWidth: 1, borderColor: '#efefef', paddingVertical: 12, marginHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  categoryBtnActive: { backgroundColor: '#efefef', borderColor: '#efefef' },
  categoryText: { color: '#d3d3d3', fontSize: 14, fontFamily: 'Quicksand-SemiBold' },
  categoryTextActive: { color: '#1a1a1a' },
  input: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold', alignSelf: 'stretch' },

  partRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, alignSelf: 'center' },
  addFriendRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', marginTop: 8, gap: 8 },
  addSmallBtn: { width: 44, height: 56, borderRadius: 12, backgroundColor: '#efefef', alignItems: 'center', justifyContent: 'center' },
  checkbox: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: '#bdbdbd', marginRight: 10, backgroundColor: 'transparent' },
  checkboxChecked: { backgroundColor: '#efefef', borderColor: '#efefef' },
  partName: { color: '#efefef', fontSize: 16, fontFamily: 'Quicksand-SemiBold' },

  adjustWrap: { marginTop: 12, backgroundColor: '#1f1f1f', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#2a2a2a', alignSelf: 'center' },
  adjustHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  adjustTitle: { color: '#d3d3d3', fontSize: 14, fontFamily: 'Quicksand-SemiBold' },
  equalizeBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#2a2a2a' },
  equalizeText: { color: '#efefef', fontSize: 12, fontFamily: 'Quicksand-SemiBold' },
  adjustRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  adjustControls: { flexDirection: 'row', alignItems: 'center' },
  bumpBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#2a2a2a', alignItems: 'center', justifyContent: 'center', marginHorizontal: 6 },
  bumpText: { color: '#efefef', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
  currency: { color: '#efefef', fontSize: 14, fontFamily: 'Quicksand-SemiBold', marginRight: 4 },
  shareInput: { width: 110, height: 40, borderRadius: 10, borderWidth: 1, borderColor: '#efefef', color: '#efefef', paddingHorizontal: 10, textAlign: 'center', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold', fontSize: 16 },

  addRow: { paddingVertical: 16 },
  addBtn: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, alignSelf: 'center' },
  addText: { color: '#ffffff', fontSize: 18, fontWeight: 'normal', fontFamily: 'Quicksand-SemiBold' },
});
