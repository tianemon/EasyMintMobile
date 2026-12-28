package com.easytier.jni

// Exact exported JNI names in EasyTier 2.7.2. Keep the rest of its management API private.
object EasyTierJNI {
  init { System.loadLibrary("easytier_android_jni") }
  @JvmStatic external fun runNetworkInstance(config: String): Int
  @JvmStatic external fun deleteNetworkInstance(instanceName: String): Int
  @JvmStatic external fun collectNetworkInfos(maxLength: Int): String?
}
