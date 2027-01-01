pipeline {
  agent any
  options { disableConcurrentBuilds() }
  triggers { pollSCM('H/2 * * * *') }
  stages {
    stage('Deploy') {
      steps {
        withCredentials([file(credentialsId: 'kubeconfig-ev', variable: 'KUBECONFIG')]) {
          sh './scripts/deploy.sh'
        }
      }
    }
  }
}
