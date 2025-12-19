/**
 * Do & Buy List App
 * @format
 */


import React from 'react';
import { StatusBar, View, ActivityIndicator } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';
import HomeScreen from './src/screens/HomeScreen';
import DoListScreen from './src/screens/DoListScreen';
import AddTaskScreen from './src/screens/AddTaskScreen';
import BuyListScreen from './src/screens/BuyListScreen';
import AddBuyItemScreen from './src/screens/AddBuyItemScreen';
import SplitBillScreen from './src/screens/SplitBillScreen';
import AddSplitScreen from './src/screens/AddSplitScreen';
import TaskInsightsScreen from './src/screens/TaskInsightsScreen';
import LoginScreen from './src/screens/Auth/LoginScreen';
import SignupScreen from './src/screens/Auth/SignupScreen';
import OtpScreen from './src/screens/Auth/OtpScreen';
import { supabase } from './src/lib/supabase';
import { initializeNotifications } from './src/services/notifications';

enableScreens();
const Stack = createNativeStackNavigator();
const AuthStack = createNativeStackNavigator();

function App() {
  const [initializing, setInitializing] = React.useState(true);
  const [session, setSession] = React.useState<any>(null);

  React.useEffect(() => {
    initializeNotifications().catch((error) => console.warn('Failed to init notifications', error));
  }, []);

  React.useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setInitializing(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
    });
    return () => { mounted = false; subscription?.unsubscribe(); };
  }, []);

  const AuthFlow = (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="Signup" component={SignupScreen} />
      <AuthStack.Screen name="OTP" component={OtpScreen} />
    </AuthStack.Navigator>
  );

  const AppFlow = (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Home" component={HomeScreenWrapper} />
      <Stack.Screen name="DoList" component={DoListScreen} />
      <Stack.Screen name="TaskInsights" component={TaskInsightsScreen} />
      <Stack.Screen name="AddTask" component={AddTaskScreen} />
      <Stack.Screen name="BuyList" component={BuyListScreen} />
      <Stack.Screen name="AddBuyItem" component={AddBuyItemScreen} />
      <Stack.Screen name="SplitBill" component={SplitBillScreen} />
      <Stack.Screen name="AddSplit" component={AddSplitScreen} />
    </Stack.Navigator>
  );

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
        {initializing ? (
          <View style={{ flex: 1, backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : session ? AppFlow : AuthFlow}
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

function HomeScreenWrapper({ navigation }: any) {
  return (
    <HomeScreen
      onPressDoList={() => navigation.navigate('DoList')}
      onPressBuyList={() => navigation.navigate('BuyList')}
      onPressSplit={() => navigation.navigate('SplitBill')}
      onPressInsights={() => navigation.navigate('TaskInsights')}
    />
  );
}

export default App;




