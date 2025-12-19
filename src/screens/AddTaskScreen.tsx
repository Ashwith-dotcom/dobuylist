import EvilIcons from '@react-native-vector-icons/evil-icons';
import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
  useWindowDimensions,
  Switch,
  Alert,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { scheduleTaskNotifications } from '../services/notifications';

type RepeatUnit = 'none' | 'day' | 'week' | 'month';

type PriorityOption = 'low' | 'normal' | 'high';

const PRIORITY_OPTIONS: Array<{ label: string; value: PriorityOption }> = [
  { label: 'Low', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'High', value: 'high' },
];

const REPEAT_OPTIONS: Array<{ label: string; value: RepeatUnit }> = [
  { label: 'No repeat', value: 'none' },
  { label: 'Daily', value: 'day' },
  { label: 'Weekly', value: 'week' },
  { label: 'Monthly', value: 'month' },
];

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function AddTaskScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<Record<string, any>, string>>();
  const { width, height } = useWindowDimensions();
  const keyboardOffset = Platform.OS === 'ios' ? 90 : Math.max(height * 0.05, 40);
  const fieldWidth = Math.min(width * 0.92, 600);
  const actionWidth = Math.min(width * 0.9, 480);

  const task = (route.params as any)?.task;
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [date, setDate] = React.useState<Date>(new Date());
  const [startTime, setStartTime] = React.useState<Date>(() => {
    const d = new Date();
    d.setSeconds(0, 0);
    return d;
  });
  const [estTime, setEstTime] = React.useState<Date>(() => {
    const d = new Date(0);
    d.setHours(1, 0, 0, 0);
    return d;
  });
  const [showDatePicker, setShowDatePicker] = React.useState(false);
  const [showStartPicker, setShowStartPicker] = React.useState(false);
  const [showEstPicker, setShowEstPicker] = React.useState(false);
  const [notifyEnabled, setNotifyEnabled] = React.useState(true);
  const [priority, setPriority] = React.useState<PriorityOption>('normal');
  const [repeatUnit, setRepeatUnit] = React.useState<RepeatUnit>('none');
  const [repeatInterval, setRepeatInterval] = React.useState<number>(1);
  const [repeatWeekdays, setRepeatWeekdays] = React.useState<number[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  const displayDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const displayStart = `${String(startTime.getHours()).padStart(2, '0')}:${String(startTime.getMinutes()).padStart(2, '0')}`;
  const displayEst = `${estTime.getHours()} hr${estTime.getHours() !== 1 ? 's' : ''} ${estTime.getMinutes()} min`;

  const dynamicStyles = React.useMemo(
    () => ({
      fieldWidth: { width: fieldWidth },
      actionWidth: { width: actionWidth },
      actionRow: { paddingHorizontal: Math.max((width - actionWidth) / 2, 16) },
    }),
    [actionWidth, fieldWidth, width],
  );

  React.useEffect(() => {
    if (task) {
      setTitle(task.title || '');
      setDescription(task.description || '');
      if (task.due_date) {
        const d = new Date(task.due_date);
        if (!Number.isNaN(d.getTime())) setDate(d);
      }
      if (task.start_time) {
        const [hh, mm] = String(task.start_time).split(':');
        const st = new Date();
        st.setHours(Number(hh) || 0, Number(mm) || 0, 0, 0);
        setStartTime(st);
      }
      const est = Number(task.estimate_minutes) || 0;
      const e = new Date(0);
      e.setHours(Math.floor(est / 60), est % 60, 0, 0);
      setEstTime(e);
      setNotifyEnabled(task.notify_enabled ?? true);
      setPriority((task.priority ?? 'normal').toLowerCase() as PriorityOption);
      const unit = (task.repeat_unit ?? 'none').toLowerCase() as RepeatUnit;
      setRepeatUnit(unit);
      setRepeatInterval(unit === 'none' ? 1 : Number(task.repeat_interval) > 0 ? Number(task.repeat_interval) : 1);
      if (unit === 'week' && Array.isArray(task.repeat_weekdays)) {
        setRepeatWeekdays(task.repeat_weekdays.map((n: any) => Number(n)).filter((n: number) => !Number.isNaN(n)));
      } else {
        setRepeatWeekdays([]);
      }
    } else {
      setNotifyEnabled(true);
      setPriority('normal');
      setRepeatUnit('none');
      setRepeatInterval(1);
      setRepeatWeekdays([]);
    }
  }, [task]);

  React.useEffect(() => {
    if (repeatUnit === 'week' && repeatWeekdays.length === 0) {
      setRepeatWeekdays([date.getDay()]);
    }
    if (repeatUnit !== 'week' && repeatWeekdays.length > 0) {
      setRepeatWeekdays([]);
    }
  }, [repeatUnit, date, repeatWeekdays.length]);

  const toggleWeekday = (day: number) => {
    setRepeatWeekdays((prev) => {
      if (prev.includes(day)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const changeInterval = (delta: number) => {
    setRepeatInterval((prev) => {
      const next = Math.max(1, Math.min(30, prev + delta));
      return next;
    });
  };

  const buildNotifyAt = () => {
    if (!notifyEnabled) return null;
    const notifyDate = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      startTime.getHours(),
      startTime.getMinutes(),
      0,
      0,
    );
    return notifyDate.toISOString();
  };

  const handleSubmit = async () => {
    if (!title.trim() || submitting) return;
    const estimate = startTimeToMinutes(estTime);
    const start = `${String(startTime.getHours()).padStart(2, '0')}:${String(startTime.getMinutes()).padStart(2, '0')}:00`;
    const due = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const notifyAt = buildNotifyAt();
    const repeatIntervalValue = repeatUnit === 'none' ? 0 : repeatInterval;
    const repeatWeekdaysValue = repeatUnit === 'week' ? repeatWeekdays : null;

    setSubmitting(true);
    try {
      if (task?.id) {
        const { error } = await supabase.rpc('update_do_task', {
          p_task_id: task.id,
          p_title: title,
          p_description: description || null,
          p_date: due,
          p_start_time: start,
          p_estimate_minutes: estimate,
          p_color: task.color || null,
          p_notify_enabled: notifyEnabled,
          p_notify_at: notifyAt,
          p_priority: priority,
          p_repeat_interval: repeatIntervalValue,
          p_repeat_unit: repeatUnit,
          p_repeat_weekdays: repeatWeekdaysValue,
        });
        if (error) throw error;
        await scheduleTaskNotifications({
          id: task.id,
          title,
          due_date: due,
          start_time: start,
          estimate_minutes: estimate,
          notify_enabled: notifyEnabled,
          notify_at: notifyAt,
          completed_at: null,
        });
      } else {
        const { data: newId, error } = await supabase.rpc('create_do_task', {
          p_title: title,
          p_description: description || null,
          p_date: due,
          p_start_time: start,
          p_estimate_minutes: estimate,
          p_color: null,
          p_notify_enabled: notifyEnabled,
          p_notify_at: notifyAt,
          p_priority: priority,
          p_repeat_interval: repeatIntervalValue,
          p_repeat_unit: repeatUnit,
          p_repeat_weekdays: repeatWeekdaysValue,
        });
        if (error) throw error;
        if (newId) {
          await scheduleTaskNotifications({
            id: String(newId),
            title,
            due_date: due,
            start_time: start,
            estimate_minutes: estimate,
            notify_enabled: notifyEnabled,
            notify_at: notifyAt,
            completed_at: null,
          });
        }
      }
      navigation.goBack();
    } catch (error: any) {
      console.error(error);
      const message = error?.message ?? 'Failed to save task';
      Alert.alert('Error', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView edges={['top']} style={s.headerArea}>
        <View style={s.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={s.iconBtn}>
            <EvilIcons name="chevron-left" size={30} color="#ffffff" />
          </TouchableOpacity>
          <Text style={s.headerTitle}>{task ? 'Edit Task' : 'Add New Task'}</Text>
          <View style={s.iconBtn} />
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={keyboardOffset}
      >
        <ScrollView
          contentContainerStyle={[s.formArea, { paddingBottom: Math.max(height * 0.08, 40) }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Name*</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Give the task a name"
              placeholderTextColor="#bdbdbd"
              style={[s.input, dynamicStyles.fieldWidth]}
            />
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Date</Text>
            <TouchableOpacity
              style={[s.inputRow, dynamicStyles.fieldWidth]}
              onPress={() => setShowDatePicker(true)}
              activeOpacity={0.85}
            >
              <Text style={s.placeholder}>{displayDate}</Text>
              <EvilIcons name="calendar" size={22} color="#bdbdbd" />
            </TouchableOpacity>
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Start Time</Text>
            <TouchableOpacity
              style={[s.inputRow, dynamicStyles.fieldWidth]}
              onPress={() => setShowStartPicker(true)}
              activeOpacity={0.85}
            >
              <Text style={s.placeholder}>{displayStart}</Text>
              <EvilIcons name="clock" size={22} color="#bdbdbd" />
            </TouchableOpacity>
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Remind Me</Text>
            <View style={[s.toggleRow, dynamicStyles.fieldWidth]}>
              <Text style={s.toggleValue}>{notifyEnabled ? 'On' : 'Off'}</Text>
              <Switch
                value={notifyEnabled}
                onValueChange={setNotifyEnabled}
                trackColor={{ false: '#555555', true: '#2d9cdb' }}
                thumbColor={Platform.OS === 'android' ? '#f0f0f0' : undefined}
                ios_backgroundColor="#444444"
              />
            </View>
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Estimated Time</Text>
            <TouchableOpacity
              style={[s.inputRow, dynamicStyles.fieldWidth]}
              onPress={() => setShowEstPicker(true)}
              activeOpacity={0.85}
            >
              <Text style={s.placeholder}>{displayEst}</Text>
              <EvilIcons name="clock" size={22} color="#bdbdbd" />
            </TouchableOpacity>
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Priority</Text>
            <View style={[s.chipRow, dynamicStyles.fieldWidth]}>
              {PRIORITY_OPTIONS.map((option) => {
                const active = priority === option.value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[s.chip, active && s.chipActive]}
                    onPress={() => setPriority(option.value)}
                    activeOpacity={0.9}
                  >
                    <Text style={[s.chipText, active && s.chipTextActive]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Repeat</Text>
            <View style={[s.chipRow, dynamicStyles.fieldWidth]}>
              {REPEAT_OPTIONS.map((option) => {
                const active = repeatUnit === option.value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[s.chip, active && s.chipActive]}
                    onPress={() => {
                      setRepeatUnit(option.value);
                      if (option.value === 'none') {
                        setRepeatInterval(1);
                      }
                    }}
                    activeOpacity={0.9}
                  >
                    <Text style={[s.chipText, active && s.chipTextActive]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {repeatUnit !== 'none' ? (
              <View style={[s.repeatRow, dynamicStyles.fieldWidth]}>
                <Text style={s.repeatLabel}>Every</Text>
                <View style={s.intervalControl}>
                  <TouchableOpacity
                    style={s.intervalBtn}
                    onPress={() => changeInterval(-1)}
                    activeOpacity={0.8}
                  >
                    <Text style={s.intervalBtnText}>-</Text>
                  </TouchableOpacity>
                  <Text style={s.intervalValue}>{repeatInterval}</Text>
                  <TouchableOpacity
                    style={s.intervalBtn}
                    onPress={() => changeInterval(1)}
                    activeOpacity={0.8}
                  >
                    <Text style={s.intervalBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.repeatLabel}>
                  {repeatUnit === 'day' ? 'day(s)' : repeatUnit === 'week' ? 'week(s)' : 'month(s)'}
                </Text>
              </View>
            ) : null}
            {repeatUnit === 'week' ? (
              <View style={[s.weekdayRow, dynamicStyles.fieldWidth]}>
                {WEEKDAY_LABELS.map((label, idx) => {
                  const active = repeatWeekdays.includes(idx);
                  return (
                    <TouchableOpacity
                      key={label}
                      style={[s.weekdayChip, active && s.weekdayChipActive]}
                      onPress={() => toggleWeekday(idx)}
                      activeOpacity={0.85}
                    >
                      <Text style={[s.weekdayText, active && s.weekdayTextActive]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>

          <View style={s.field}>
            <Text style={[s.label, dynamicStyles.fieldWidth]}>Description</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Describe the task"
              placeholderTextColor="#bdbdbd"
              style={[s.input, s.multiline, dynamicStyles.fieldWidth]}
              multiline
            />
          </View>
        </ScrollView>

        {showDatePicker ? (
          <DateTimePicker
            value={date}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'spinner'}
            onChange={(event, selectedDate) => {
              if (Platform.OS !== 'ios') setShowDatePicker(false);
              if (selectedDate) setDate(selectedDate);
            }}
          />
        ) : null}
        {showStartPicker ? (
          <DateTimePicker
            value={startTime}
            mode="time"
            is24Hour
            display={Platform.OS === 'ios' ? 'spinner' : 'spinner'}
            onChange={(event, selectedDate) => {
              if (Platform.OS !== 'ios') setShowStartPicker(false);
              if (selectedDate) setStartTime(selectedDate);
            }}
          />
        ) : null}
        {showEstPicker ? (
          <DateTimePicker
            value={estTime}
            mode="time"
            is24Hour
            display={Platform.OS === 'ios' ? 'spinner' : 'spinner'}
            onChange={(event, selectedDate) => {
              if (Platform.OS !== 'ios') setShowEstPicker(false);
              if (selectedDate) setEstTime(selectedDate);
            }}
          />
        ) : null}

        <SafeAreaView edges={['bottom']}>
          <View style={[s.addRow, dynamicStyles.actionRow]}>
            <TouchableOpacity
              style={[s.addBtn, dynamicStyles.actionWidth]}
              onPress={handleSubmit}
              disabled={!title.trim() || submitting}
            >
              <Text style={s.addText}>{submitting ? 'Saving…' : task ? 'Save' : 'Add'}</Text>
              <EvilIcons name="arrow-right" size={32} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

function startTimeToMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  headerArea: { backgroundColor: '#1a1a1a' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  iconBtn: { width: 44, padding: 6 },
  headerTitle: { color: '#ffffff', fontSize: 20, fontFamily: 'Quicksand-SemiBold' },
  formArea: { paddingHorizontal: 0, paddingTop: 12, alignItems: 'center' },
  field: { marginBottom: 18, width: '100%', alignItems: 'center' },
  label: { color: '#d3d3d3', fontSize: 14, marginBottom: 6, fontFamily: 'Quicksand-SemiBold', alignSelf: 'flex-start', paddingLeft: 20 },
  input: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, color: '#efefef', backgroundColor: '#242424', fontFamily: 'Quicksand-SemiBold' },
  multiline: { height: 120, textAlignVertical: 'top', paddingTop: 12 },
  inputRow: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, backgroundColor: '#242424', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  placeholder: { color: '#bdbdbd', fontFamily: 'Quicksand-SemiBold', fontSize: 16 },
  toggleRow: { borderWidth: 1, borderColor: '#efefef', borderRadius: 12, paddingHorizontal: 12, height: 56, backgroundColor: '#242424', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggleValue: { color: '#efefef', fontFamily: 'Quicksand-SemiBold', fontSize: 16 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: '#4a4a4a', backgroundColor: '#242424' },
  chipActive: { backgroundColor: '#efefef', borderColor: '#efefef' },
  chipText: { color: '#d3d3d3', fontFamily: 'Quicksand-SemiBold', fontSize: 13 },
  chipTextActive: { color: '#1a1a1a' },
  repeatRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 12 },
  repeatLabel: { color: '#d3d3d3', fontFamily: 'Quicksand-SemiBold', fontSize: 13 },
  intervalControl: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: '#242424', borderWidth: 1, borderColor: '#4a4a4a' },
  intervalBtn: { paddingHorizontal: 12, paddingVertical: 6 },
  intervalBtnText: { color: '#efefef', fontFamily: 'Quicksand-SemiBold', fontSize: 18 },
  intervalValue: { color: '#efefef', fontFamily: 'Quicksand-SemiBold', fontSize: 16, paddingHorizontal: 8 },
  weekdayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  weekdayChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#4a4a4a', backgroundColor: '#242424' },
  weekdayChipActive: { backgroundColor: '#efefef', borderColor: '#efefef' },
  weekdayText: { color: '#d3d3d3', fontFamily: 'Quicksand-SemiBold', fontSize: 12 },
  weekdayTextActive: { color: '#1a1a1a' },
  addRow: { paddingVertical: 16 },
  addBtn: { backgroundColor: 'transparent', borderColor: '#ffffff', borderWidth: 1, borderRadius: 999, paddingVertical: 16, paddingHorizontal: 45, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15, alignSelf: 'center' },
  addText: { color: '#ffffff', fontSize: 18, fontFamily: 'Quicksand-SemiBold' },
});
