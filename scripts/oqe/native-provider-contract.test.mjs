import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
test('pinned SQLite provider global-close hazard and read-only secret contract are explicitly guarded',()=>{
 const provider=readFileSync('node_modules/@capacitor-community/sqlite/android/src/main/java/com/getcapacitor/community/database/sqlite/CapacitorSQLite.java','utf8')
 const method=provider.split('public Boolean checkEncryptionSecret(String passphrase) throws Exception')[1]?.split('public String getNCDatabasePath')[0]
 assert.match(method??'',/closeAllConnections\(\);[\s\S]+uSecret.checkEncryptionSecret/)
 const helper=readFileSync('node_modules/@capacitor-community/sqlite/android/src/main/java/com/getcapacitor/community/database/sqlite/SQLite/UtilsSecret.java','utf8')
 assert.match(helper,/public static String getPassphrase\(\)[\s\S]+sharedPreferences.getString\("secret"/)
 const driver=readFileSync('src/local-db/android-sqlcipher-runtime.ts','utf8')
 assert.doesNotMatch(driver,/await sql\.checkEncryptionSecret\(|await sql\.checkConnectionsConsistency\(/)
})
