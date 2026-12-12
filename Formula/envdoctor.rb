class Envdoctor < Formula
  desc "Scan a project's environment configuration from a native Mac app or Terminal"
  homepage "https://github.com/moshekhorshidi/envdoctor"
  url "https://github.com/moshekhorshidi/envdoctor.git",
      revision: "05f70fbcadc8b5ebd1cbd2584921682a88b9eb9f"
  version "0.3.1"
  license "MIT"

  depends_on macos: :ventura

  def install
    system "scripts/build-macos"
    prefix.install "build/macos/EnvDoctor.app"
    bin.write_exec_script prefix/"EnvDoctor.app/Contents/Resources/envdoctor"
  end

  def caveats
    <<~EOS
      Start Docker Desktop or your local Docker engine before scanning.
      Open the project picker with 'envdoctor app'.
      Run 'envdoctor scan' in JavaScript, TypeScript, Python or Go projects.
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/envdoctor --version").strip
    assert_match "envdoctor scan", shell_output("#{bin}/envdoctor --help")
    system "/usr/bin/codesign", "--verify", "--strict", prefix/"EnvDoctor.app"
  end
end
