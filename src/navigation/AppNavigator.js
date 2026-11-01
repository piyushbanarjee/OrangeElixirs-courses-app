import React  from "react";
import { NavigationContainer} from "@react-navigation/native"
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {Ionicons} from '@expo/vector-icons'


import SplashScreen from '../screens/SplashScreen';
import SignUpScreen from '../screens/SignUpScreen';
import HomeScreen from '../screens/HomeScreen';
import ForumScreen from '../screens/ForumScreen';
import CoursesScreen from '../screens/CoursesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import PinSetupScreen from '../screens/PinSetupScreen';
import PinLoginScreen from '../screens/PinLoginScreen';
import CoursePlayerScreen from '../screens/CoursePlayerScreen';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CourseDetailsScreen from '../screens/CourseDetailsScreen';
import PurchaseHistoryScreen from '../screens/PurchaseHistoryScreen';
import {colors} from '../theme/colors';
import { protectScreen } from './ProtectedScreen';


const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs(){
    return(
        <Tab.Navigator
        screenOptions={({route}) => ({
            headerShown:false,
            tabBarActiveTintColor:colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle:{
                backgroundColor:colors.white,
                borderTopColor:colors.peach,
            },
            tabBarIcon:({focused, color, size}) => {
                const icons = {
                    Home: focused ? 'home': 'home-outline',
                    Forum: focused ? 'chatbubbles': 'chatbubbles-outline',
                    Courses: focused ? 'book' : 'book-outline',
                    Profile: focused ? 'person': 'person-outline',
                };
                return <Ionicons name= {icons[route.name]} size ={size} color = {color}/>
            },
        })}
        >
            <Tab.Screen name = "Home" component = {HomeScreen}/>
            <Tab.Screen name = "Forum" component={ForumScreen}/> 
            <Tab.Screen name = "Courses" component={CoursesScreen}/> 
            <Tab.Screen name = "Profile" component={ProfileScreen}/> 
        </Tab.Navigator>
    );
}

const ProtectedMain = protectScreen(MainTabs);
const ProtectedPlayer = protectScreen(CoursePlayerScreen);
const ProtectedPdf = protectScreen(PdfViewerScreen);
const ProtectedNotifications = protectScreen(NotificationsScreen);
const ProtectedDetails = protectScreen(CourseDetailsScreen);
const ProtectedPurchases = protectScreen(PurchaseHistoryScreen);

export default function AppNavigator(){
    return(
        <NavigationContainer>
            <Stack.Navigator screenOptions={{headerShown:false}}>
                <Stack.Screen name= "Splash" component={SplashScreen}/>
                <Stack.Screen name= "SignUp" component={SignUpScreen}/>
                <Stack.Screen name= "Main" component={ProtectedMain}/>
                <Stack.Screen name="PinSetup" component={PinSetupScreen} />
                <Stack.Screen name="PinLogin" component={PinLoginScreen} />
                <Stack.Screen name="Notifications" component={ProtectedNotifications} />
                <Stack.Screen name="CourseDetails" component={ProtectedDetails} />
                <Stack.Screen name="PurchaseHistory" component={ProtectedPurchases} />
                <Stack.Screen name="CoursePlayer" component={ProtectedPlayer} />
                <Stack.Screen 
                    name="PdfViewer" 
                    component={ProtectedPdf}
                    options={({ route }) => ({ 
                        headerShown: true, 
                        title: route.params?.title || 'Notes',
                        headerStyle: { backgroundColor: colors.white },
                        headerTintColor: colors.primary,
                        headerTitleStyle: { fontWeight: 'bold' }
                    })} 
                />
            </Stack.Navigator>
        </NavigationContainer>
    );

}
