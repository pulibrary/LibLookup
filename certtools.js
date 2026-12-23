import * as selfsigned from 'selfsigned';
import * as fs from 'node:fs';
import * as path from 'path';
import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';

export async function generateCertificate(certDir) {
  const attrs = [{ name: 'commonName', value: 'localhost' }];
  var expDate = new Date();
  expDate.setDate(expDate.getDate() + 30); // Set expiration date to 30 days from now
  const pems = await selfsigned.generate(attrs, {
    notAfterDate: expDate,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' }
        ]
      },
      {
        name: 'basicConstraints',
        cA: true, 
        pathLenConstraint: 0, 
        critical: true        
      }
    ]
  });


  const certPath = path.join(certDir, 'localhost.crt');
  const keyPath = path.join(certDir, 'localhost.key');

  fs.writeFileSync(certPath, pems.cert);
  fs.writeFileSync(keyPath, pems.private);

  return { certPath, keyPath };
}

export function verifyCertificate(certDir) {
  try {
    const certPem = fs.readFileSync(path.join(certDir, 'localhost.crt'));
    const cert = new X509Certificate(certPem);

    console.log('Valid From:', cert.validFrom);
    console.log('Valid To:', cert.validTo);

    // Check if currently expired
    const isExpired = new Date() > new Date(cert.validTo);
    console.log('Expired:', isExpired);
    return !isExpired
  } catch {
    return false;
  }
}

export function installCertificate(certPath) {
  return new Promise((resolve, reject) => {
    const platform = process.platform;

    if (platform === 'win32') {
      // Installs to Current User's Trusted Root Certification Authorities
      execFile('certutil', ['-user', '-addstore', 'Root', certPath], (err, stdout, stderr) => {
        if (err) return reject(stderr || err);
        resolve(stdout);
      });
    } else if (platform === 'darwin') {
      // Installs to the current user's login keychain
      const keychain = path.join(process.env.HOME, 'Library/Keychains/login.keychain-db');
      execFile(
        'security',
        ['add-trusted-cert', '-d', '-r', 'trustRoot', '-k', keychain, certPath],
        (err, stdout, stderr) => {
          if (err) return reject(stderr || err);
          resolve(stdout);
        }
      );
    } else {
      reject(new Error('Unsupported OS for automated user-store installation'));
    }
  });
}