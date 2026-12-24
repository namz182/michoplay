#[cfg(not(target_os = "android"))]
static CREDENTIAL_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn validate_key(key: &str) -> Result<(), String> {
    if matches!(key, "api-token" | "auth-pkce-verifier") {
        Ok(())
    } else {
        Err("This credential is not supported.".into())
    }
}

#[tauri::command]
pub(crate) async fn credential_load(
    key: String,
    bridge: tauri::State<'_, crate::MediaBridge>,
) -> Result<Option<String>, String> {
    validate_key(&key)?;
    #[cfg(target_os = "android")]
    {
        let plugin = crate::android_media_plugin(&bridge)?;
        let result: serde_json::Value =
            crate::call_android_media(plugin, "credentialLoad", serde_json::json!({"key": key}))
                .await?;
        Ok(result
            .get("value")
            .and_then(|value| value.as_str())
            .map(str::to_owned))
    }
    #[cfg(not(target_os = "android"))]
    let _ = bridge;
    #[cfg(not(target_os = "android"))]
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CREDENTIAL_LOCK.lock().map_err(|_| "Credential storage is busy.".to_owned())?;
        let entry = keyring::Entry::new("app.michoplay.desktop", &key)
            .map_err(|_| "Secure credential storage is unavailable.".to_owned())?;
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Secure credential storage is unavailable. Unlock your system keyring and try again.".into()),
        }
    }).await.map_err(|_| "Credential storage could not be read.".to_owned())?
}

#[tauri::command]
pub(crate) async fn credential_save(
    key: String,
    value: Option<String>,
    bridge: tauri::State<'_, crate::MediaBridge>,
) -> Result<(), String> {
    validate_key(&key)?;
    if value.as_ref().is_some_and(|value| value.len() > 8192) {
        return Err("This credential is too large.".into());
    }
    #[cfg(target_os = "android")]
    {
        let plugin = crate::android_media_plugin(&bridge)?;
        let _: serde_json::Value = crate::call_android_media(
            plugin,
            "credentialSave",
            serde_json::json!({"key": key, "value": value}),
        )
        .await?;
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    let _ = bridge;
    #[cfg(not(target_os = "android"))]
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CREDENTIAL_LOCK.lock().map_err(|_| "Credential storage is busy.".to_owned())?;
        let entry = keyring::Entry::new("app.michoplay.desktop", &key)
            .map_err(|_| "Secure credential storage is unavailable.".to_owned())?;
        let result = match value {
            Some(value) => entry.set_password(&value),
            None => entry.delete_credential(),
        };
        match result {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("Your session could not be saved securely. Unlock your system keyring and try again.".into()),
        }
    }).await.map_err(|_| "Credential storage could not be updated.".to_owned())?
}
