import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function SplashScreen({ navigation }) {

    useEffect(() => {
        const timer = setTimeout(() => {
            navigation.replace('SignUp'); // 👈 change 'Home' to your actual next screen name
        }, 2000); // waits 2 seconds

        return () => clearTimeout(timer); // cleanup
    }, []);

    return (
        <View style={styles.container}>
            <Text style={styles.text}>SplashScreen</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    text: { fontSize: 20 }
});