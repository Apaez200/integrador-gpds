// One multibranch pipeline per project of the monorepo. Only branches `test` and `prod` are built;
// each job reads the Jenkinsfile from its own project folder. Idempotent: existing jobs are left alone.
import jenkins.model.Jenkins
import jenkins.branch.BranchSource
import jenkins.scm.impl.trait.WildcardSCMHeadFilterTrait
import org.jenkinsci.plugins.github_branch_source.GitHubSCMSource
import org.jenkinsci.plugins.github_branch_source.BranchDiscoveryTrait
import org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject
import org.jenkinsci.plugins.workflow.multibranch.WorkflowBranchProjectFactory
import com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger

def owner = System.getenv('GITHUB_OWNER')
def repo = System.getenv('GITHUB_REPO')
if (!owner || !repo) { println('[init] GITHUB_OWNER/GITHUB_REPO not set, skipping jobs'); return }

def j = Jenkins.instance
['app1-inventario', 'app2-citas', 'app3-biblioteca'].each { name ->
    if (j.getItem(name) != null) return
    def p = j.createProject(WorkflowMultiBranchProject, name)
    p.setDisplayName(name)
    p.setDescription("Pipelines de test y prod para ${name}")
    def src = new GitHubSCMSource(owner, repo, "https://github.com/${owner}/${repo}", false)
    src.setId(name)
    src.setCredentialsId('github-token')
    src.setTraits([new BranchDiscoveryTrait(1), new WildcardSCMHeadFilterTrait('test prod', '')])
    p.getSourcesList().add(new BranchSource(src))
    def factory = new WorkflowBranchProjectFactory()
    factory.setScriptPath("${name}/Jenkinsfile")
    p.setProjectFactory(factory)
    // Safety net when a webhook is missed; the GitHub webhook triggers the real scan.
    p.addTrigger(new PeriodicFolderTrigger('5m'))
    p.save()
    println("[init] job ${name} created")
}
