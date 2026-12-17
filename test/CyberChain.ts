import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

const CC = 1n;
const NET_BADGE = 101n;
const SOC_BADGE = 102n;
const DFIR_BADGE = 103n;
const ADV_BADGE = 104n;
const PASS = 201n;
const FOUNDATIONS = 1n;
const ADVANCED = 2n;

async function deployFixture() {
  const [admin, student, other] = await ethers.getSigners();
  const cyberChain = await ethers.deployContract("CyberChain");
  return { cyberChain, admin, student, other };
}

// Student finishes challenges 1-3 (300 CC, three badges).
async function foundationsFixture() {
  const f = await deployFixture();
  for (const id of [1n, 2n, 3n]) {
    await f.cyberChain.approveCompletion(f.student.address, id);
  }
  return f;
}

// Student also buys the pass and finishes challenge 4.
async function allCompleteFixture() {
  const f = await foundationsFixture();
  await f.cyberChain.connect(f.student).purchaseAccess();
  await f.cyberChain.approveCompletion(f.student.address, 4n);
  return f;
}

describe("CyberChain", function () {
  describe("Deployment", function () {
    it("assigns the deployer as administrator", async function () {
      const { cyberChain, admin } = await networkHelpers.loadFixture(deployFixture);
      expect(await cyberChain.owner()).to.equal(admin.address);
    });

    it("registers the four built-in challenges", async function () {
      const { cyberChain } = await networkHelpers.loadFixture(deployFixture);
      expect(await cyberChain.getChallengeIds()).to.deep.equal([1n, 2n, 3n, 4n]);
      const advanced = await cyberChain.challenges(4n);
      expect(advanced.title).to.equal("Advanced SOC Investigations");
      expect(advanced.reward).to.equal(200n);
      expect(advanced.badgeId).to.equal(ADV_BADGE);
      expect(advanced.premium).to.equal(true);
      expect(await cyberChain.nextCertificateId()).to.equal(10001n);
    });
  });

  describe("Challenge registration", function () {
    it("lets the administrator create a bonus challenge", async function () {
      const { cyberChain } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.createChallenge(5n, "Phishing Triage", 75n, SOC_BADGE, false))
        .to.emit(cyberChain, "ChallengeCreated")
        .withArgs(5n, "Phishing Triage", 75n, SOC_BADGE, false);
      expect(await cyberChain.getChallengeIds()).to.deep.equal([1n, 2n, 3n, 4n, 5n]);
    });

    it("blocks non-owners from creating challenges", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.connect(student).createChallenge(5n, "X", 10n, NET_BADGE, false))
        .to.be.revertedWithCustomError(cyberChain, "OwnableUnauthorizedAccount")
        .withArgs(student.address);
    });

    it("rejects invalid challenge parameters", async function () {
      const { cyberChain } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.createChallenge(0n, "X", 10n, NET_BADGE, false)).to.be.revertedWith("Invalid challenge ID");
      await expect(cyberChain.createChallenge(1n, "X", 10n, NET_BADGE, false)).to.be.revertedWith("Challenge exists");
      await expect(cyberChain.createChallenge(5n, "", 10n, NET_BADGE, false)).to.be.revertedWith("Title required");
      await expect(cyberChain.createChallenge(5n, "X", 0n, NET_BADGE, false)).to.be.revertedWith("Invalid reward");
      await expect(cyberChain.createChallenge(5n, "X", 10n, PASS, false)).to.be.revertedWith("Invalid badge");
      await expect(cyberChain.createChallenge(5n, "X", 10n, CC, false)).to.be.revertedWith("Invalid badge");
    });
  });

  describe("Completion approval", function () {
    it("rewards students with coins and a badge", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.approveCompletion(student.address, 1n))
        .to.emit(cyberChain, "CompletionApproved")
        .withArgs(student.address, 1n, 50n, NET_BADGE);
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(50n);
      expect(await cyberChain.balanceOf(student.address, NET_BADGE)).to.equal(1n);
      expect(await cyberChain.completed(student.address, 1n)).to.equal(true);
    });

    it("prevents unauthorized reward issuance", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.connect(student).approveCompletion(student.address, 1n))
        .to.be.revertedWithCustomError(cyberChain, "OwnableUnauthorizedAccount");
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(0n);
    });

    it("prevents duplicate challenge rewards", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await cyberChain.approveCompletion(student.address, 1n);
      await expect(cyberChain.approveCompletion(student.address, 1n)).to.be.revertedWith("Already completed");
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(50n);
    });

    it("rejects an invalid challenge or the zero address", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.approveCompletion(student.address, 99n)).to.be.revertedWith("Invalid challenge");
      await expect(cyberChain.approveCompletion(ethers.ZeroAddress, 1n)).to.be.revertedWith("Invalid student");
    });

    it("does not mint a second copy of a badge already held", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await cyberChain.createChallenge(5n, "Bonus networking", 30n, NET_BADGE, false);
      await cyberChain.approveCompletion(student.address, 1n);
      await cyberChain.approveCompletion(student.address, 5n);
      expect(await cyberChain.balanceOf(student.address, NET_BADGE)).to.equal(1n);
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(80n);
    });

    it("rejects premium challenges without an access pass", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await expect(cyberChain.approveCompletion(student.address, 4n)).to.be.revertedWith("Access pass required");
    });
  });

  describe("Access pass", function () {
    it("rejects purchases with insufficient coins", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await cyberChain.approveCompletion(student.address, 2n); // 100 CC
      await expect(cyberChain.connect(student).purchaseAccess()).to.be.revertedWith("Insufficient CyberCoins");
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(100n);
      expect(await cyberChain.hasAccess(student.address)).to.equal(false);
    });

    it("burns 200 CC and mints exactly one pass", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(foundationsFixture);
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(300n);
      await expect(cyberChain.connect(student).purchaseAccess())
        .to.emit(cyberChain, "AccessPurchased")
        .withArgs(student.address, 200n);
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(100n);
      expect(await cyberChain.balanceOf(student.address, PASS)).to.equal(1n);
      expect(await cyberChain.hasAccess(student.address)).to.equal(true);
    });

    it("rejects a second purchase", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(allCompleteFixture);
      await expect(cyberChain.connect(student).purchaseAccess()).to.be.revertedWith("Access already purchased");
    });

    it("allows the premium challenge once the pass is held", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(allCompleteFixture);
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(300n);
      expect(await cyberChain.balanceOf(student.address, ADV_BADGE)).to.equal(1n);
    });
  });

  describe("Certificates", function () {
    it("rejects certificates for incomplete paths", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await cyberChain.approveCompletion(student.address, 1n);
      await expect(cyberChain.connect(student).claimCertificate(FOUNDATIONS)).to.be.revertedWith("Path not completed");
      await expect(cyberChain.connect(student).claimCertificate(3n)).to.be.revertedWith("Invalid path");
    });

    it("issues and verifies unique certificates for both paths", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(allCompleteFixture);
      expect(await cyberChain.isPathComplete(student.address, FOUNDATIONS)).to.equal(true);
      expect(await cyberChain.isPathComplete(student.address, ADVANCED)).to.equal(true);

      await expect(cyberChain.connect(student).claimCertificate(FOUNDATIONS))
        .to.emit(cyberChain, "CertificateIssued")
        .withArgs(student.address, FOUNDATIONS, 10001n);
      await expect(cyberChain.connect(student).claimCertificate(ADVANCED))
        .to.emit(cyberChain, "CertificateIssued")
        .withArgs(student.address, ADVANCED, 10002n);

      expect(await cyberChain.certificateOf(student.address, FOUNDATIONS)).to.equal(10001n);
      expect(await cyberChain.balanceOf(student.address, 10002n)).to.equal(1n);
      const [valid, holder, pathId, issuedAt] = await cyberChain.verifyCertificate(10002n);
      expect(valid).to.equal(true);
      expect(holder).to.equal(student.address);
      expect(pathId).to.equal(ADVANCED);
      expect(issuedAt).to.be.greaterThan(0n);
    });

    it("rejects claiming the same certificate twice", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(foundationsFixture);
      await cyberChain.connect(student).claimCertificate(FOUNDATIONS);
      await expect(cyberChain.connect(student).claimCertificate(FOUNDATIONS)).to.be.revertedWith("Certificate already issued");
    });

    it("reports unknown certificate IDs as invalid", async function () {
      const { cyberChain } = await networkHelpers.loadFixture(deployFixture);
      const [valid, holder] = await cyberChain.verifyCertificate(12345n);
      expect(valid).to.equal(false);
      expect(holder).to.equal(ethers.ZeroAddress);
    });
  });

  describe("Transfers", function () {
    it("allows CyberCoin transfers between accounts", async function () {
      const { cyberChain, student, other } = await networkHelpers.loadFixture(foundationsFixture);
      await cyberChain.connect(student).safeTransferFrom(student.address, other.address, CC, 20n, "0x");
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(280n);
      expect(await cyberChain.balanceOf(other.address, CC)).to.equal(20n);
    });

    it("prevents transferring achievement badges", async function () {
      const { cyberChain, student, other } = await networkHelpers.loadFixture(foundationsFixture);
      await expect(cyberChain.connect(student).safeTransferFrom(student.address, other.address, NET_BADGE, 1n, "0x"))
        .to.be.revertedWith("Asset is non-transferable");
    });

    it("prevents transferring the access pass and certificates", async function () {
      const { cyberChain, student, other } = await networkHelpers.loadFixture(allCompleteFixture);
      await cyberChain.connect(student).claimCertificate(FOUNDATIONS);
      await expect(cyberChain.connect(student).safeTransferFrom(student.address, other.address, PASS, 1n, "0x"))
        .to.be.revertedWith("Asset is non-transferable");
      await expect(cyberChain.connect(student).safeTransferFrom(student.address, other.address, 10001n, 1n, "0x"))
        .to.be.revertedWith("Asset is non-transferable");
    });

    it("rejects a batch that mixes coins with a credential", async function () {
      const { cyberChain, student, other } = await networkHelpers.loadFixture(foundationsFixture);
      await expect(cyberChain.connect(student).safeBatchTransferFrom(student.address, other.address, [CC, DFIR_BADGE], [10n, 1n], "0x"))
        .to.be.revertedWith("Asset is non-transferable");
      expect(await cyberChain.balanceOf(student.address, CC)).to.equal(300n);
    });

    it("rejects transfers above the balance or by an unapproved account", async function () {
      const { cyberChain, student, other } = await networkHelpers.loadFixture(foundationsFixture);
      await expect(cyberChain.connect(student).safeTransferFrom(student.address, other.address, CC, 301n, "0x"))
        .to.be.revertedWithCustomError(cyberChain, "ERC1155InsufficientBalance");
      await expect(cyberChain.connect(other).safeTransferFrom(student.address, other.address, CC, 1n, "0x"))
        .to.be.revertedWithCustomError(cyberChain, "ERC1155MissingApprovalForAll");
    });
  });

  describe("Metadata", function () {
    it("only lets the administrator set the metadata URI", async function () {
      const { cyberChain, student } = await networkHelpers.loadFixture(deployFixture);
      await cyberChain.setMetadataURI("ipfs://example/{id}.json");
      expect(await cyberChain.uri(1n)).to.equal("ipfs://example/{id}.json");
      await expect(cyberChain.connect(student).setMetadataURI("x"))
        .to.be.revertedWithCustomError(cyberChain, "OwnableUnauthorizedAccount");
    });
  });
});
