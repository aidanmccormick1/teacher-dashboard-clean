type OAuthClientTrustNoticeProps = {
  clientName: string;
  redirectUri: string;
};

export function OAuthClientTrustNotice({ clientName, redirectUri }: OAuthClientTrustNoticeProps) {
  let callbackHost: string;
  try {
    callbackHost = new URL(redirectUri).host;
  } catch {
    callbackHost = 'Unknown destination';
  }

  return (
    <div className="notice warning" role="note">
      <p>
        The client name is provided by the app and is not verified: <strong>{clientName}</strong>
      </p>
      <p>
        If you continue, the authorization code will be sent to <strong>{callbackHost}</strong>.
      </p>
    </div>
  );
}
