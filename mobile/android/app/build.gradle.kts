import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Ключ подписи выпусков. В GitHub Actions файл ключа и пароли приходят из секретов репозитория
// (ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD).
// Локально можно положить android/key.properties (storeFile, storePassword, keyAlias, keyPassword) — он в .gitignore.
// Нет ни того, ни другого — сборка подписывается отладочным ключом, как раньше (для разработки).
val keyProps = Properties().apply {
    val f = rootProject.file("key.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun keyValue(prop: String, env: String): String? = keyProps.getProperty(prop) ?: System.getenv(env)?.takeIf { it.isNotEmpty() }
val releaseStoreFile = keyValue("storeFile", "ANDROID_KEYSTORE_PATH")

// Push через Firebase. Настройки — файл google-services.json из консоли Firebase (в .gitignore; в GitHub Actions
// приходит из секрета GOOGLE_SERVICES_JSON). Делаем то же, что плагин google-services: кладём их в ресурсы APK.
// Нет файла — сборка без Firebase, уведомления работают по-старому (проверка раз в 15 минут).
val firebaseValues: Map<String, String> = file("google-services.json").takeIf { it.exists() }?.let { f ->
    val root = JsonSlurper().parse(f) as Map<*, *>
    val project = root["project_info"] as Map<*, *>
    val client = (root["client"] as List<*>).map { it as Map<*, *> }.firstOrNull {
        ((it["client_info"] as Map<*, *>)["android_client_info"] as Map<*, *>)["package_name"] == "kg.zakup.zakup_kg"
    } ?: throw GradleException("google-services.json: нет приложения kg.zakup.zakup_kg")
    mapOf(
        "google_app_id" to (client["client_info"] as Map<*, *>)["mobilesdk_app_id"].toString(),
        "google_api_key" to ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"].toString(),
        "gcm_defaultSenderId" to project["project_number"].toString(),
        "project_id" to project["project_id"].toString(),
    )
} ?: emptyMap()

android {
    // Lint в релизной сборке падает на коде плагинов (image_picker): проверка не нужна для сборки APK
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
    namespace = "kg.zakup.zakup_kg"
    // Уведомления (flutter_local_notifications) требуют сборку под Android API 37; на каких телефонах работает, это не меняет
    compileSdk = maxOf(flutter.compileSdkVersion, 37)
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // Нужно для уведомлений (flutter_local_notifications)
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        resValues = true
    }

    defaultConfig {
        firebaseValues.forEach { (name, value) -> resValue("string", name, value) }
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "kg.zakup.zakup_kg"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (releaseStoreFile != null) {
            create("release") {
                storeFile = file(releaseStoreFile)
                storePassword = keyValue("storePassword", "ANDROID_KEYSTORE_PASSWORD")
                keyAlias = keyValue("keyAlias", "ANDROID_KEY_ALIAS")
                keyPassword = keyValue("keyPassword", "ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (releaseStoreFile != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
