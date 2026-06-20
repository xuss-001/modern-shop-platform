import { connectDB } from "../db/db";
import { UserRepository } from "../repositories/user.repository";

import { EmailService } from "./email.service";
import { SessionService } from "./session.service";
import { TokensService } from "./tokens.service";

const userRepository = new UserRepository(connectDB());
const emailService = new EmailService(userRepository);
const tokensService = new TokensService();
const sessionService = new SessionService(undefined, tokensService);

export { emailService, sessionService, tokensService };
