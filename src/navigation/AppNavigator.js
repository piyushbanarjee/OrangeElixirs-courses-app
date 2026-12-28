import React from "react";
import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DefaultTheme, NavigationContainer, createNavigationContainerRef } from "@react-navigation/native"
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {Ionicons} from '@expo/vector-icons'
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { parseAppDeepLink } from '../domain/deepLinks.mjs';
import { pinStore } from '../security/pin';
import { clearBiometricPref } from '../security/biometrics';
import { isSessionUnlocked, setPendingNavigation, unlockSession } from '../security/session';
import { useContentBundle } from '../hooks/useContentBundle';
import { getSupportUnreadCount } from '../services/supportApi';
import { studentApi } from '../services/studentApi';
import LegalConsentScreen from '../screens/LegalConsentScreen';
import { NewSupportRequestScreen, SupportRequestsScreen, SupportThreadScreen } from '../screens/SupportScreen';


import SplashScreen from '../screens/SplashScreen';
import AgeGateScreen from '../screens/AgeGateScreen';
import SignUpScreen from '../screens/SignUpScreen';
import HomeScreen from '../screens/HomeScreen';
import ReviewerSignInScreen from '../screens/ReviewerSignInScreen';
import CoursesScreen from '../screens/CoursesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen, { AccountSettingsScreen } from '../screens/SettingsScreen';
import LegalScreen from '../screens/LegalScreen';
import PinSetupScreen from '../screens/PinSetupScreen';
import PinLoginScreen from '../screens/PinLoginScreen';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CourseDetailsScreen from '../screens/CourseDetailsScreen';
import PurchaseHistoryScreen from '../screens/PurchaseHistoryScreen';
import {colors} from '../theme/colors';
import { protectScreen } from './ProtectedScreen';


const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationTheme = {
    ...DefaultTheme,
    colors: { ...DefaultTheme.colors, background: colors.background, card: colors.background, text: colors.textDark },
};

function MainTabs({ navigation, route }){
    const [pendingConsents, setPendingConsents] = React.useState([]);
    const [signedIn, setSignedIn] = React.useState(() => Boolean(auth.currentUser));
    const [sessionEntitlement, setSessionEntitlement] = React.useState(route?.params?.entitlement || '');
    const [supportUnread, setSupportUnread] = React.useState(0);
    const syncedUidRef = React.useRef('');
    const { unreadAnnouncements } = useContentBundle();

    const refreshSupportUnread = React.useCallback(() => {
        if (!auth.currentUser) { setSupportUnread(0); return; }
        getSupportUnreadCount()
            .then(res => setSupportUnread(Number.isInteger(res?.unreadCount) ? res.unreadCount : 0))
            .catch(() => {});
    }, []);

    React.useEffect(() => {
        const stopFocus = navigation.addListener('focus', refreshSupportUnread);
        return () => stopFocus();
    }, [navigation, refreshSupportUnread]);

    React.useEffect(() => {
        let active = true;
        const stopAuth = onAuthStateChanged(auth, async user => {
            if (!active) return;
            setSignedIn(Boolean(user));
            if (!user) {
                syncedUidRef.current = '';
                setPendingConsents([]);
                setSessionEntitlement('');
                setSupportUnread(0);
                return;
            }
            refreshSupportUnread();
            studentApi('/legal/status')
                .then(res => {
                    if (active) setPendingConsents((res?.items || []).filter(i => i.needsAcceptance));
                })
                .catch(() => {});

            if (syncedUidRef.current === user.uid) return;
            syncedUidRef.current = user.uid;
            try {
                await AsyncStorage.removeItem('user_pin');
                const session = await studentApi('/account/session', {});
                if (!active || auth.currentUser?.uid !== user.uid) return;
                const entitlement = session?.entitlement || 'none';
                setSessionEntitlement(entitlement);
                if (entitlement === 'active') {
                    if (isSessionUnlocked()) return;
                    const [savedPin, skipped] = await Promise.all([
                        pinStore.hasPin(user.uid),
                        AsyncStorage.getItem(`pin_offer_skipped:${user.uid}`).catch(() => null),
                    ]);
                    if (!active || auth.currentUser?.uid !== user.uid || isSessionUnlocked()) return;
                    if (savedPin) {
                        navigation.replace('PinLogin');
                    } else if (skipped === '1') {
                        unlockSession(user.uid);
                    } else {
                        navigation.replace('PinSetup');
                    }
                } else {
                    await pinStore.clearPin(user.uid).catch(() => {});
                    await clearBiometricPref(user.uid);
                    unlockSession(user.uid);
                }
            } catch {
                if (active) syncedUidRef.current = '';
            }
        });
        return () => { active = false; stopAuth(); };
    }, [navigation, refreshSupportUnread]);

    if (signedIn && pendingConsents.length > 0) {
        return (
            <LegalConsentScreen
                items={pendingConsents}
                onAccepted={() => setPendingConsents([])}
                onDecline={() => navigation.reset({ index: 0, routes: [{ name: 'Main' }] })}
            />
        );
    }

    const totalUnread = unreadAnnouncements + supportUnread;
    return(
        <Tab.Navigator
        screenOptions={({route}) => ({
            headerShown:false,
            tabBarActiveTintColor:colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle:{
                backgroundColor:colors.background,
                borderTopColor:colors.peach,
            },
            tabBarIcon:({focused, color, size}) => {
                const icons = {
                    Home: focused ? 'home': 'home-outline',
                    Course: focused ? 'book' : 'book-outline',
                    Updates: focused ? 'notifications' : 'notifications-outline',
                    Profile: focused ? 'person': 'person-outline',
                };
                return <Ionicons name= {icons[route.name]} size ={size} color = {color}/>
            },
        })}
        >
            <Tab.Screen name = "Home" component = {HomeScreen} initialParams={{ entitlement: sessionEntitlement || route?.params?.entitlement }}/>
            <Tab.Screen name = "Course" component={CoursesScreen}/>
            <Tab.Screen name = "Updates" component={NotificationsScreen} options={{ tabBarBadge: totalUnread > 0 ? (totalUnread > 99 ? '99+' : totalUnread) : undefined }}/>
            {signedIn && <Tab.Screen name = "Profile" component={ProtectedProfile}/>}
        </Tab.Navigator>
    );
}

const ProtectedProfile = protectScreen(ProfileScreen);
const ProtectedSettings = protectScreen(SettingsScreen);
const ProtectedAccount = protectScreen(AccountSettingsScreen);
const ProtectedPdf = protectScreen(PdfViewerScreen);
const ProtectedNotifications = protectScreen(NotificationsScreen);
const ProtectedDetails = protectScreen(CourseDetailsScreen);
const ProtectedPurchases = protectScreen(PurchaseHistoryScreen);

function GuestFreePdfScreen(props) {
    const isGuest = !auth.currentUser;
    const isFree = props.route?.params?.isFree === true;
    React.useEffect(() => {
        if (isGuest && !isFree) {
            props.navigation.replace('AgeGate');
        }
    }, [isGuest, isFree, props.navigation]);

    if (isGuest) {
        return isFree ? <PdfViewerScreen {...props}/> : null;
    }
    return <ProtectedPdf {...props}/>;
}

const navigationRef = createNavigationContainerRef();

export default function AppNavigator(){
    React.useEffect(() => {
        const handleIncoming = url => {
            const target = parseAppDeepLink(url);
            if (!target) return;
            if (isSessionUnlocked() && navigationRef.isReady()) {
                navigationRef.navigate(target.name, target.params);
            } else {
                setPendingNavigation(target);
            }
        };
        Linking.getInitialURL().then(url => { if (url) handleIncoming(url); }).catch(() => {});
        const sub = Linking.addEventListener('url', ({ url }) => handleIncoming(url));
        return () => sub.remove();
    }, []);

    return(
        <NavigationContainer ref={navigationRef} theme={navigationTheme}>
            <Stack.Navigator screenOptions={{headerShown:false}}>
                <Stack.Screen name= "Splash" component={SplashScreen}/>
                <Stack.Screen name= "AgeGate" component={AgeGateScreen} options={{ headerShown: true, title: 'Before you continue' }}/>
                <Stack.Screen name= "SignUp" component={SignUpScreen}/>
                <Stack.Screen name="ReviewerSignIn" component={ReviewerSignInScreen}
                    options={{ headerShown: true, title: 'Sign-in help' }}/>
                <Stack.Screen name= "Main" component={MainTabs}/>
                <Stack.Screen name="PinSetup" component={PinSetupScreen} />
                <Stack.Screen name="PinLogin" component={PinLoginScreen} options={{ gestureEnabled: false }} />
                <Stack.Screen name="Settings" component={ProtectedSettings} options={{ headerShown: true, title: 'Settings' }}/>
                <Stack.Screen name="Legal" component={LegalScreen} options={{ headerShown: true, title: 'Legal & policies' }}/>
                <Stack.Screen name="AccountSettings" component={ProtectedAccount} options={{ headerShown: true, title: 'Account' }}/>
                <Stack.Screen name="Notifications" component={ProtectedNotifications} options={{ headerShown: true, title: 'Notifications' }} />
                <Stack.Screen name="CourseDetails" component={ProtectedDetails} />
                <Stack.Screen name="PurchaseHistory" component={ProtectedPurchases} options={{ headerShown: true, title: 'My purchases' }} />
                <Stack.Screen name="Support" component={SupportRequestsScreen} options={{ headerShown: true, title: 'My requests' }} />
                <Stack.Screen name="NewSupportRequest" component={NewSupportRequestScreen} options={{ headerShown: true, title: 'New request' }} />
                <Stack.Screen name="SupportThread" component={SupportThreadScreen} options={{ headerShown: true, title: 'Request' }} />
                <Stack.Screen 
                    name="PdfViewer" 
                    component={GuestFreePdfScreen}
                    options={({ route }) => ({ 
                        headerShown: true,
                        gestureEnabled: false,
                        title: route.params?.title || 'Notes',
                        headerTintColor: colors.primary,
                        headerTitleStyle: { fontWeight: 'bold' }
                    })} 
                />
            </Stack.Navigator>
        </NavigationContainer>
    );

}
