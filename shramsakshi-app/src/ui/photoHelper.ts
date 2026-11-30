import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Paths } from 'expo-file-system';
import type { WorkerClient } from '../voice/workerClient';

/**
 * Captures or picks a 1:1 compressed profile photo (~<80 KB), copies it into
 * persistent document storage so Android cache sweeps never delete it, and
 * optionally backs it up to Cloudflare R2.
 */
export async function pickAndPersistProfilePhoto(args: {
  source: 'camera' | 'gallery';
  profileId: string;
  workerClient?: WorkerClient;
}): Promise<string | null> {
  if (args.source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return null;
    const res = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (res.canceled || !res.assets[0]?.uri) return null;
    return persistAndUpload(res.assets[0].uri, args.profileId, args.workerClient);
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchImageLibraryAsync({
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (res.canceled || !res.assets[0]?.uri) return null;
  return persistAndUpload(res.assets[0].uri, args.profileId, args.workerClient);
}

async function persistAndUpload(
  srcUri: string,
  profileId: string,
  workerClient?: WorkerClient,
): Promise<string> {
  const destUri = `${Paths.document.uri}profile_${profileId}.jpg`;
  try {
    await FileSystem.copyAsync({ from: srcUri, to: destUri });
  } catch {
    return srcUri;
  }

  if (workerClient?.enabled) {
    try {
      const b64 = await FileSystem.readAsStringAsync(destUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await workerClient.backupPhoto(profileId, b64, 'image/jpeg').catch(() => false);
    } catch {
      // Non-fatal: local photo is already persisted.
    }
  }
  return destUri;
}
