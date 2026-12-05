// Creates Jenkins credentials at startup:
//   * github-token        -> GitHub user + token (from env vars)
//   * app<N>-<env>-env    -> one "Secret file" per app/environment, loaded from /var/lib/jenkins/creds/*.env
// Values never live in the repo; the files are provisioned on the server with mode 600.
import jenkins.model.Jenkins
import com.cloudbees.plugins.credentials.CredentialsScope
import com.cloudbees.plugins.credentials.SystemCredentialsProvider
import com.cloudbees.plugins.credentials.domains.Domain
import com.cloudbees.plugins.credentials.impl.UsernamePasswordCredentialsImpl
import org.jenkinsci.plugins.plaincredentials.impl.FileCredentialsImpl
import com.cloudbees.plugins.credentials.SecretBytes

def store = Jenkins.instance.getExtensionList(SystemCredentialsProvider.class)[0].getStore()
def domain = Domain.global()

def upsert = { String id, def credential ->
    def existing = store.getCredentials(domain).find { it.id == id }
    if (existing) {
        store.updateCredentials(domain, existing, credential)
    } else {
        store.addCredentials(domain, credential)
    }
}

def ghUser = System.getenv('GITHUB_USER')
def ghToken = System.getenv('GITHUB_TOKEN')
if (ghUser && ghToken) {
    upsert('github-token', new UsernamePasswordCredentialsImpl(
        CredentialsScope.GLOBAL, 'github-token', 'GitHub access for the integrador repo', ghUser, ghToken))
}

def dir = new File('/var/lib/jenkins/creds')
if (dir.exists()) {
    dir.listFiles().findAll { it.name.endsWith('.env') }.each { f ->
        def id = f.name.replace('.env', '')
        upsert(id, new FileCredentialsImpl(
            CredentialsScope.GLOBAL, id, "Environment variables for ${id}", f.name, SecretBytes.fromBytes(f.bytes)))
    }
}
println('[init] credentials loaded')
