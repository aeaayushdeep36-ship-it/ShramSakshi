import { Link, Stack } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import { Screen } from '@/src/ui/blocks';
import { COLORS, SIZES } from '@/src/ui/theme';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Oops!' }} />
      <Screen style={styles.wrap}>
        <Text style={styles.title}>This screen doesn&apos;t exist.</Text>
        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>Go to home screen!</Text>
        </Link>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: SIZES.fontBig, fontWeight: '800', color: COLORS.ink },
  link: { marginTop: 15, paddingVertical: 15 },
  linkText: { fontSize: 16, fontWeight: '800', color: COLORS.amber },
});
