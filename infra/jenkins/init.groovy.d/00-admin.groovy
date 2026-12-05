// Adds a dedicated automation admin ("integrador") next to the existing users and fixes the Jenkins URL.
// The password comes from the INTEGRADOR_ADMIN_PASSWORD env var (systemd EnvironmentFile), never from the repo.
import jenkins.model.Jenkins
import jenkins.model.JenkinsLocationConfiguration
import hudson.security.HudsonPrivateSecurityRealm

def j = Jenkins.instance
def pass = System.getenv('INTEGRADOR_ADMIN_PASSWORD')
def realm = j.getSecurityRealm()
if (pass && realm instanceof HudsonPrivateSecurityRealm && realm.getUser('integrador') == null) {
    realm.createAccount('integrador', pass)
    println('[init] user integrador created')
}
def url = System.getenv('PUBLIC_URL')
if (url) {
    def loc = JenkinsLocationConfiguration.get()
    if (loc.getUrl() != url) { loc.setUrl(url); loc.save() }
}
